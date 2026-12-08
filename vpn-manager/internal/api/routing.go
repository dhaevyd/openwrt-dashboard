package api

import (
	"encoding/json"
	"net/http"

	"github.com/dhaevyd/vpn-manager/internal/devices"
	"github.com/dhaevyd/vpn-manager/internal/providers"
	"github.com/dhaevyd/vpn-manager/internal/routing"
)

func (s *Server) handleListPolicies(w http.ResponseWriter, r *http.Request) {
	policies, err := s.routing.ListPolicies(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"policies": policies})
}

func (s *Server) handleCreatePolicy(w http.ResponseWriter, r *http.Request) {
	var in routing.NewPolicyInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	rec, err := s.routing.CreatePolicy(r.Context(), in)
	if err != nil {
		// Policy may or may not be stored; include the record when we have it.
		writeJSON(w, http.StatusBadRequest, map[string]interface{}{
			"error":   err.Error(),
			"policy":  rec,
			"applied": false,
		})
		return
	}
	writeJSON(w, http.StatusCreated, rec)
}

func (s *Server) handleDeletePolicy(w http.ResponseWriter, r *http.Request) {
	if err := s.routing.DeletePolicy(r.Context(), r.PathValue("id")); err != nil {
		s.writeTunnelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleTogglePolicy(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid body")
		return
	}
	if err := s.routing.SetPolicyEnabled(r.Context(), r.PathValue("id"), body.Enabled); err != nil {
		s.writeTunnelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleRoutingStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.routing.Current())
}

func (s *Server) handleRoutingReconcile(w http.ResponseWriter, r *http.Request) {
	status, err := s.routing.Reconcile(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]interface{}{
			"error":  err.Error(),
			"status": status,
		})
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *Server) handleDevices(w http.ResponseWriter, r *http.Request) {
	list, err := devices.Discover(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"devices": list})
}

type providerAdapter struct {
	Name         string                 `json:"name"`
	Description  string                 `json:"description"`
	Protocol     string                 `json:"protocol"`
	TunnelReady  bool                   `json:"tunnel_ready"`
	Capabilities providers.Capabilities `json:"capabilities"`
}

// handleProviders returns the adapter catalogue plus the registered accounts.
func (s *Server) handleProviders(w http.ResponseWriter, r *http.Request) {
	adapters := make([]providerAdapter, 0)
	for _, p := range providers.All() {
		adapters = append(adapters, providerAdapter{
			Name:         p.Name(),
			Description:  p.Description(),
			Protocol:     p.Protocol(),
			TunnelReady:  p.TunnelReady(),
			Capabilities: p.Capabilities(),
		})
	}
	accounts, err := s.providers.List(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"adapters": adapters, "accounts": accounts})
}

func (s *Server) handleAddProvider(w http.ResponseWriter, r *http.Request) {
	var in providers.NewAccountInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	account, err := s.providers.Create(r.Context(), in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, account)
}

func (s *Server) handleUpdateProvider(w http.ResponseWriter, r *http.Request) {
	var in providers.NewAccountInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	account, err := s.providers.Update(r.Context(), r.PathValue("id"), in)
	if err != nil {
		s.writeTunnelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, account)
}

func (s *Server) handleDeleteProvider(w http.ResponseWriter, r *http.Request) {
	if err := s.providers.Delete(r.Context(), r.PathValue("id")); err != nil {
		s.writeTunnelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
