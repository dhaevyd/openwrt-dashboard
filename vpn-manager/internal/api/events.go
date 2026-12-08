package api

import (
	"database/sql"
	"fmt"
	"net/http"
	"time"
)

// handleEventStream streams new event rows as Server-Sent Events.
//
// SSE (not WebSocket) because it needs no extra dependency, survives the
// dashboard's server-side proxy untouched and is a single direction anyway.
func (s *Server) handleEventStream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "streaming unsupported")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.WriteHeader(http.StatusOK)
	fmt.Fprint(w, "retry: 5000\n\n")
	flusher.Flush()

	var lastID int64
	_ = s.store.DB().QueryRowContext(r.Context(),
		`SELECT COALESCE(MAX(id), 0) FROM events`).Scan(&lastID)

	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
			rows, err := s.store.DB().QueryContext(r.Context(),
				`SELECT id, type, payload, created_at FROM events WHERE id > ? ORDER BY id LIMIT 50`, lastID)
			if err != nil {
				continue
			}
			for rows.Next() {
				var (
					id        int64
					typ       string
					payload   string
					createdAt string
				)
				if err := rows.Scan(&id, &typ, &payload, &createdAt); err != nil {
					continue
				}
				lastID = id
				fmt.Fprintf(w, "id: %d\nevent: %s\ndata: {\"id\":%d,\"type\":%q,\"payload\":%s,\"created_at\":%q}\n\n",
					id, typ, id, typ, payload, createdAt)
			}
			rows.Close()
			fmt.Fprint(w, ": keepalive\n\n")
			flusher.Flush()
		}
	}
}

var _ = sql.ErrNoRows
