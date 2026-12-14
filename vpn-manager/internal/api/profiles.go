package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/dhaevyd/vpn-manager/internal/tunnels"
)

type createProfileRequest struct {
	Name     string `json:"name"`
	Provider string `json:"provider"`
	Protocol string `json:"protocol"`
	Config   string `json:"config"`
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Server) handleListProfiles(w http.ResponseWriter, r *http.Request) {
	profiles, err := s.tunnels.List(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"profiles": profiles})
}

func (s *Server) handleCreateProfile(w http.ResponseWriter, r *http.Request) {
	var req createProfileRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}

	// A tunnel must match its provider's protocol, and only ready adapters can
	// actually run tunnels today.
	if req.Provider != "" {
		account, found, perr := s.providers.GetByLabel(r.Context(), req.Provider)
		if perr != nil {
			writeError(w, http.StatusInternalServerError, perr.Error())
			return
		}
		if !found {
			writeError(w, http.StatusBadRequest, fmt.Sprintf("unknown provider %q — register it first", req.Provider))
			return
		}
		protocol := req.Protocol
		if protocol == "" {
			protocol = tunnels.DetectProtocol(req.Config)
		}
		if account.Protocol != "" && account.Protocol != protocol {
			writeError(w, http.StatusBadRequest,
				fmt.Sprintf("provider %q only carries %s configs, got %s", req.Provider, account.Protocol, protocol))
			return
		}
		if !account.TunnelReady {
			writeError(w, http.StatusBadRequest,
				fmt.Sprintf("provider %q is registered but its tunnel driver is not implemented yet", req.Provider))
			return
		}
	}

	profile, err := s.tunnels.Create(r.Context(), tunnels.NewProfileInput{
		Name:     req.Name,
		Provider: req.Provider,
		Protocol: req.Protocol,
		Config:   req.Config,
		Username: req.Username,
		Password: req.Password,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, profile)
}

func (s *Server) handleGetProfile(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	profile, err := s.tunnels.Get(r.Context(), id)
	if err != nil {
		s.writeTunnelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, profile)
}

type updateProfileRequest struct {
	Name      string                 `json:"name"`
	Provider  string                 `json:"provider"`
	Protocol  string                 `json:"protocol"`
	Config    string                 `json:"config"`
	Username  string                 `json:"username"`
	Password  string                 `json:"password"`
	WireGuard *tunnels.WireGuardEdit `json:"wireguard"`
}

func (s *Server) handleUpdateProfile(w http.ResponseWriter, r *http.Request) {
	var req updateProfileRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	profile, err := s.tunnels.Update(r.Context(), r.PathValue("id"), tunnels.EditInput{
		Name:      req.Name,
		Provider:  req.Provider,
		Protocol:  req.Protocol,
		Config:    req.Config,
		Username:  req.Username,
		Password:  req.Password,
		WireGuard: req.WireGuard,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, profile)
}

func (s *Server) handleDeleteProfile(w http.ResponseWriter, r *http.Request) {
	if err := s.tunnels.Delete(r.Context(), r.PathValue("id")); err != nil {
		s.writeTunnelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleConnect(w http.ResponseWriter, r *http.Request) {
	conn, err := s.tunnels.Connect(r.Context(), r.PathValue("id"))
	if err != nil {
		s.writeTunnelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, conn)
}

func (s *Server) handleDisconnect(w http.ResponseWriter, r *http.Request) {
	if err := s.tunnels.Disconnect(r.Context(), r.PathValue("id")); err != nil {
		s.writeTunnelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleProfileStatus(w http.ResponseWriter, r *http.Request) {
	status, err := s.tunnels.Status(r.Context(), r.PathValue("id"))
	if err != nil {
		s.writeTunnelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *Server) handleListConnections(w http.ResponseWriter, r *http.Request) {
	conns, err := s.tunnels.ListConnections(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"connections": conns})
}

// writeTunnelError maps domain errors onto HTTP status codes.
func (s *Server) writeTunnelError(w http.ResponseWriter, err error) {
	switch {
	case tunnels.IsNotFound(err):
		writeError(w, http.StatusNotFound, "profile not found")
	case errors.Is(err, tunnels.ErrNotFound):
		writeError(w, http.StatusNotFound, "not found")
	default:
		writeError(w, http.StatusInternalServerError, err.Error())
	}
}
func (s *Server) handleToggleProfile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	id := r.PathValue("id")
	if body.Enabled {
		conn, err := s.tunnels.Connect(r.Context(), id)
		if err != nil {
			s.writeTunnelError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, conn)
	} else {
		if err := s.tunnels.Disconnect(r.Context(), id); err != nil {
			s.writeTunnelError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
}
