// Package logging wires slog to stderr (procd) and to a file on the USB drive.
package logging

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"
)

// Setup returns a logger writing to stderr and, when possible, to path.
func Setup(level, path string) (*slog.Logger, func() error, error) {
	var lvl slog.Level
	switch level {
	case "debug":
		lvl = slog.LevelDebug
	case "warn":
		lvl = slog.LevelWarn
	case "error":
		lvl = slog.LevelError
	default:
		lvl = slog.LevelInfo
	}

	writers := []io.Writer{os.Stderr}
	var closer io.Closer

	if path != "" {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err == nil {
			f, ferr := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o640)
			if ferr == nil {
				writers = append(writers, f)
				closer = f
			}
		}
	}

	handler := slog.NewTextHandler(io.MultiWriter(writers...), &slog.HandlerOptions{Level: lvl})
	log := slog.New(handler).With("service", "vpn-manager")

	closeFn := func() error {
		if closer != nil {
			return closer.Close()
		}
		return nil
	}
	return log, closeFn, nil
}
