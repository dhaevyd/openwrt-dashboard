package storage

import (
	"log/slog"
	"os"
)

type slogLogger = slog.Logger

// newTestLogger keeps test output readable.
func newTestLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
}
