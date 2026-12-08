// Package service contains startup orchestration that spans subsystems.
package service

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/dhaevyd/vpn-manager/internal/recovery"
	"github.com/dhaevyd/vpn-manager/internal/routing"
	"github.com/dhaevyd/vpn-manager/internal/tunnels"
)

// Recover restores the last known-good state after a reboot or crash.
//
// Order matters: stale interfaces are cleaned first, then tunnels are brought
// up, and only then are routing policies (including fail-closed ones) applied.
func Recover(ctx context.Context, mgr *tunnels.Manager, routingMgr *routing.Manager, internalDir string, log *slog.Logger) error {
	st, found, err := recovery.Read(internalDir)
	if err != nil {
		return fmt.Errorf("read recovery state: %w", err)
	}
	if !found {
		log.Info("recovery: no snapshot, nothing to restore")
		return nil
	}

	if removed, cerr := mgr.CleanupOrphans(ctx); cerr != nil {
		log.Warn("recovery: orphan cleanup failed", "err", cerr.Error())
	} else if len(removed) > 0 {
		log.Info("recovery: cleaned orphan interfaces", "count", len(removed))
	}

	for _, c := range st.Connections {
		attemptCtx, cancel := context.WithTimeout(ctx, 40*time.Second)
		conn, cerr := mgr.Connect(attemptCtx, c.ProfileID)
		cancel()
		if cerr != nil {
			log.Warn("recovery: tunnel reconnect failed", "profile", c.ProfileID, "err", cerr.Error())
			continue
		}
		log.Info("recovery: tunnel restored", "profile", c.ProfileID, "iface", conn.Interface)
	}

	status, rerr := routingMgr.Reconcile(ctx)
	if rerr != nil {
		log.Error("recovery: routing apply failed", "err", rerr.Error())
		return rerr
	}
	log.Info("recovery: routing restored", "policies", len(status.Policies), "strict", status.StrictEnforcement)
	return nil
}
