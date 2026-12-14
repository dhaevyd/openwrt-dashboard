// Command vpn-manager is the OpenWrt VPN Manager daemon (M1 skeleton).
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/dhaevyd/vpn-manager/internal/api"
	"github.com/dhaevyd/vpn-manager/internal/config"
	"github.com/dhaevyd/vpn-manager/internal/deps"
	"github.com/dhaevyd/vpn-manager/internal/logging"
	"github.com/dhaevyd/vpn-manager/internal/providers"
	"github.com/dhaevyd/vpn-manager/internal/recovery"
	"github.com/dhaevyd/vpn-manager/internal/routing"
	"github.com/dhaevyd/vpn-manager/internal/secret"
	"github.com/dhaevyd/vpn-manager/internal/service"
	"github.com/dhaevyd/vpn-manager/internal/storage"
	"github.com/dhaevyd/vpn-manager/internal/tunnels"
)

// version is injected at build time via -ldflags "-X main.version=...".
var version = "0.0.3"

func main() {
	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "vpn-manager: %v\n", err)
		os.Exit(1)
	}
}

func run() error {
	var (
		configPath  = flag.String("config", "/etc/vpn-manager/config.json", "path to config.json")
		showVersion = flag.Bool("version", false, "print version and exit")
		installDeps = flag.Bool("install-deps", false, "install missing router packages and exit")
	)
	flag.Parse()

	if *showVersion {
		fmt.Println(version)
		return nil
	}

	if *installDeps {
		ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
		defer cancel()
		added, err := deps.System().Ensure(ctx)
		if err != nil {
			return fmt.Errorf("install dependencies: %w", err)
		}
		if len(added) == 0 {
			fmt.Println("dependencies already installed")
			return nil
		}
		fmt.Println("installed:", strings.Join(added, " "))
		return nil
	}

	cfg, err := config.Load(*configPath)
	if err != nil {
		return err
	}

	log, closeLog, err := logging.Setup(cfg.Logging.Level, cfg.LogPath())
	if err != nil {
		return err
	}
	defer closeLog()

	log.Info("starting vpn-manager", "version", version, "config", *configPath)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// Wait for USB storage before touching the database (fail closed).
	store, err := storage.Open(ctx, cfg.Storage, log)
	if err != nil {
		return err
	}
	defer store.Close()

	if ver, verr := store.SchemaVersion(ctx); verr != nil {
		log.Warn("read schema version", "err", verr.Error())
	} else {
		log.Info("schema ready", "version", ver)
	}

	// Snapshot before serving traffic, then prune to the newest 7.
	if backup, berr := store.Backup(ctx, 7); berr != nil {
		log.Warn("startup backup failed", "err", berr.Error())
	} else {
		log.Info("startup backup written", "path", backup)
	}

	// Last known-good state lives on internal flash, independent of the USB drive.
	if st, found, rerr := recovery.Read(cfg.Storage.InternalDir); rerr != nil {
		log.Warn("read recovery state", "err", rerr.Error())
	} else if !found {
		if werr := recovery.Write(cfg.Storage.InternalDir, recovery.State{}); werr != nil {
			log.Warn("initialise recovery state", "err", werr.Error())
		} else {
			log.Info("recovery state initialised", "path", recovery.Path(cfg.Storage.InternalDir))
		}
	} else {
		log.Info("recovery state loaded", "connections", len(st.Connections), "policies", len(st.Policies))
	}

	// Encryption key lives on internal flash, separate from the USB database.
	key, err := secret.LoadOrCreateKey(cfg.Storage.InternalDir)
	if err != nil {
		return err
	}
	box, err := secret.New(key)
	if err != nil {
		return err
	}
	// Covers manual deploys and firmware upgrades that drop packages. A failure
	// (no WAN yet) must not stop the daemon.
	depCtx, depCancel := context.WithTimeout(ctx, 2*time.Minute)
	if added, derr := deps.System().Ensure(depCtx); derr != nil {
		log.Warn("install dependencies", "err", derr.Error())
	} else if len(added) > 0 {
		log.Info("installed dependencies", "packages", strings.Join(added, " "))
	}
	depCancel()

	manager := tunnels.NewManager(store, box, log)
	manager.SetRecoveryDir(cfg.Storage.InternalDir)
	routingMgr := routing.NewManager(store, log, "wan", cfg.Storage.DataDir, cfg.Storage.InternalDir)
	routingMgr.EnsureInterface = manager.EnsurePrepared
	providerSvc := providers.NewService(store, box, log)

	// M6: restore tunnels and routing (fail-closed policies included) before
	// the API starts accepting changes.
	if rerr := service.Recover(ctx, manager, routingMgr, cfg.Storage.InternalDir, log); rerr != nil {
		log.Error("startup recovery failed", "err", rerr.Error())
	}

	srv := &http.Server{
		Addr:              cfg.API.Listen,
		Handler:           api.New(log, store, manager, routingMgr, providerSvc, cfg.API.Token, version).Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Info("http api listening", "addr", cfg.API.Listen)
		if serr := srv.ListenAndServe(); serr != nil && !errors.Is(serr, http.ErrServerClosed) {
			errCh <- serr
		}
	}()

	select {
	case <-ctx.Done():
		log.Info("shutdown signal received")
	case serr := <-errCh:
		return serr
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Warn("http shutdown", "err", err.Error())
	}
	if backup, berr := store.Backup(shutdownCtx, 7); berr != nil {
		log.Warn("shutdown backup failed", "err", berr.Error())
	} else {
		log.Info("shutdown backup written", "path", backup)
	}
	log.Info("stopped")
	return nil
}
