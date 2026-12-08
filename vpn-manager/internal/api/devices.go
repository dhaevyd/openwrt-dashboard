package api

import (
	"encoding/json"
	"net/http"

	"github.com/dhaevyd/vpn-manager/internal/devices"
)

// handleListStaticLeases reads all vpnmanager-owned static DHCP leases from UCI.
func (s *Server) handleListStaticLeases(w http.ResponseWriter, r *http.Request) {
	leases, err := devices.ReadStaticLeases(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, leases)
}

// handleWriteStaticLeases replaces all vpnmanager-owned static leases.
// Body: JSON array of StaticLease objects.
func (s *Server) handleWriteStaticLeases(w http.ResponseWriter, r *http.Request) {
	var leases []devices.StaticLease
	if err := json.NewDecoder(r.Body).Decode(&leases); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}

	backupDir := s.store.DataDir() + "/backups"
	if err := devices.WriteStaticLeases(r.Context(), leases, backupDir); err != nil {
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "count": len(leases)})
}
