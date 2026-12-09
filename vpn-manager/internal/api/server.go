// Package api exposes the versioned HTTP API consumed by the dashboard.
package api

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/dhaevyd/vpn-manager/internal/providers"
	"github.com/dhaevyd/vpn-manager/internal/routing"
	"github.com/dhaevyd/vpn-manager/internal/storage"
	"github.com/dhaevyd/vpn-manager/internal/tunnels"
)

// Server is the dashboard-facing API.
type Server struct {
	log       *slog.Logger
	store     *storage.Store
	tunnels   *tunnels.Manager
	routing   *routing.Manager
	providers *providers.Service
	token     string
	version   string
	started   time.Time
}

// New builds an API server.
func New(log *slog.Logger, store *storage.Store, mgr *tunnels.Manager, routingMgr *routing.Manager, providerSvc *providers.Service, token, version string) *Server {
	return &Server{
		log: log, store: store, tunnels: mgr, routing: routingMgr, providers: providerSvc,
		token: token, version: version, started: time.Now(),
	}
}

// Handler returns the fully wired http.Handler.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	// Unauthenticated liveness/readiness probe (no secrets in payload).
	mux.HandleFunc("GET /healthz", s.handleHealth)

	// Authenticated API surface.
	mux.Handle("GET /api/v1/vpn/status", s.auth(http.HandlerFunc(s.handleStatus)))
	mux.Handle("GET /api/v1/vpn/profiles", s.auth(http.HandlerFunc(s.handleListProfiles)))
	mux.Handle("POST /api/v1/vpn/profiles", s.auth(http.HandlerFunc(s.handleCreateProfile)))
	mux.Handle("GET /api/v1/vpn/profiles/{id}", s.auth(http.HandlerFunc(s.handleGetProfile)))
	mux.Handle("PATCH /api/v1/vpn/profiles/{id}", s.auth(http.HandlerFunc(s.handleUpdateProfile)))
	mux.Handle("DELETE /api/v1/vpn/profiles/{id}", s.auth(http.HandlerFunc(s.handleDeleteProfile)))
	mux.Handle("PATCH /api/v1/vpn/profiles/{id}/enabled", s.auth(http.HandlerFunc(s.handleToggleProfile)))
	mux.Handle("POST /api/v1/vpn/profiles/{id}/connect", s.auth(http.HandlerFunc(s.handleConnect)))
	mux.Handle("POST /api/v1/vpn/profiles/{id}/disconnect", s.auth(http.HandlerFunc(s.handleDisconnect)))
	mux.Handle("GET /api/v1/vpn/profiles/{id}/status", s.auth(http.HandlerFunc(s.handleProfileStatus)))
	mux.Handle("GET /api/v1/vpn/connections", s.auth(http.HandlerFunc(s.handleListConnections)))
	mux.Handle("GET /api/v1/vpn/policies", s.auth(http.HandlerFunc(s.handleListPolicies)))
	mux.Handle("POST /api/v1/vpn/policies", s.auth(http.HandlerFunc(s.handleCreatePolicy)))
	mux.Handle("DELETE /api/v1/vpn/policies/{id}", s.auth(http.HandlerFunc(s.handleDeletePolicy)))
	mux.Handle("PATCH /api/v1/vpn/policies/{id}", s.auth(http.HandlerFunc(s.handleTogglePolicy)))
	mux.Handle("GET /api/v1/vpn/routing/status", s.auth(http.HandlerFunc(s.handleRoutingStatus)))
	mux.Handle("POST /api/v1/vpn/routing/reconcile", s.auth(http.HandlerFunc(s.handleRoutingReconcile)))
	mux.Handle("GET /api/v1/vpn/devices", s.auth(http.HandlerFunc(s.handleDevices)))
	mux.Handle("GET /api/v1/vpn/devices/leases", s.auth(http.HandlerFunc(s.handleListStaticLeases)))
	mux.Handle("PUT /api/v1/vpn/devices/leases", s.auth(http.HandlerFunc(s.handleWriteStaticLeases)))
	mux.Handle("GET /api/v1/vpn/providers", s.auth(http.HandlerFunc(s.handleProviders)))
	mux.Handle("POST /api/v1/vpn/providers", s.auth(http.HandlerFunc(s.handleAddProvider)))
	mux.Handle("PATCH /api/v1/vpn/providers/{id}", s.auth(http.HandlerFunc(s.handleUpdateProvider)))
	mux.Handle("DELETE /api/v1/vpn/providers/{id}", s.auth(http.HandlerFunc(s.handleDeleteProvider)))
	mux.Handle("GET /api/v1/vpn/events/stream", s.auth(http.HandlerFunc(s.handleEventStream)))
	mux.Handle("GET /api/v1/vpn/connectivity", s.auth(http.HandlerFunc(s.handleConnectivity)))

	return s.withLogging(mux)
}

type healthResponse struct {
	Status         string  `json:"status"`
	Version        string  `json:"version"`
	UptimeSeconds  float64 `json:"uptime_seconds"`
	Time           string  `json:"time"`
	StorageReady   bool    `json:"storage_ready"`
	DatabaseOK     bool    `json:"database_ok"`
	DataDir        string  `json:"data_dir"`
	StorageProblem string  `json:"storage_problem,omitempty"`
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()

	resp := healthResponse{
		Status:        "ok",
		Version:       s.version,
		UptimeSeconds: time.Since(s.started).Seconds(),
		Time:          time.Now().UTC().Format(time.RFC3339),
		StorageReady:  s.store != nil,
		DatabaseOK:    s.store != nil,
	}
	if s.store != nil {
		resp.DataDir = s.store.DataDir()
		if err := s.store.Ping(ctx); err != nil {
			resp.Status = "degraded"
			resp.DatabaseOK = false
			resp.StorageProblem = err.Error()
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

type statusResponse struct {
	Version       string        `json:"version"`
	SchemaVersion int           `json:"schema_version"`
	Protocol      []string      `json:"protocols_supported"`
	Tunnels       []interface{} `json:"tunnels"`
	Routing       string        `json:"routing"`
	Note          string        `json:"note"`
}

func (s *Server) handleStatus(w http.ResponseWriter, r *http.Request) {
	schema, err := s.store.SchemaVersion(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "schema version unavailable"})
		return
	}

	// M2: state tables exist, tunnel driver still pending (M3).
	writeJSON(w, http.StatusOK, statusResponse{
		Version:       s.version,
		SchemaVersion: schema,
		Protocol:      []string{"wireguard", "openvpn"},
		Tunnels:       []interface{}{},
		Routing:       s.routingLabel(),
		Note:          "WireGuard tunnels + pbr policy routing; state restored on boot",
	})
}

func (s *Server) auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hdr := r.Header.Get("Authorization")
		token := strings.TrimPrefix(hdr, "Bearer ")
		if len(token) == 0 || subtle.ConstantTimeCompare([]byte(token), []byte(s.token)) != 1 {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) withLogging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		s.log.Debug("http",
			"method", r.Method,
			"path", r.URL.Path,
			"status", rec.status,
			"remote", r.RemoteAddr,
			"duration_ms", time.Since(start).Milliseconds(),
		)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

// Flush forwards to the underlying ResponseWriter so SSE streams work through
// the logging middleware.
func (r *statusRecorder) Flush() {
	if f, ok := r.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

type connectivityResponse struct {
	Internet    bool   `json:"internet"`
	WanOK       bool   `json:"wan_ok"`
	WanGateway  string `json:"wan_gateway,omitempty"`
	VpnServerOK bool   `json:"vpn_server_ok"`
	Error       string `json:"error,omitempty"`
}

func (s *Server) handleConnectivity(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()

	resp := connectivityResponse{}

	// WAN gateway check — standard default for the router
	const wanGW = "192.168.1.254"
	resp.WanGateway = wanGW
	conn, err := (&net.Dialer{Timeout: 2 * time.Second}).DialContext(ctx, "tcp", wanGW+":80")
	if err == nil {
		conn.Close()
		resp.WanOK = true
	}

	// Internet check via DNS resolution
	addrs, err := net.DefaultResolver.LookupHost(ctx, "one.one.one.one")
	if err == nil && len(addrs) > 0 {
		resp.Internet = true
	}

	// VPN server reachability — probe the first peer endpoint across active profiles
	profiles, lerr := s.tunnels.List(ctx)
	resp.VpnServerOK = true // optimistic default when no peers configured
	if lerr == nil {
		for _, p := range profiles {
			for _, peer := range p.Peers {
				if peer.Endpoint == "" {
					continue
				}
				host := peer.Endpoint
				// strip port if present so we can dial with our own timeout
				if h, _, splitErr := net.SplitHostPort(peer.Endpoint); splitErr == nil {
					host = h + ":51820"
				}
				pc, dialErr := (&net.Dialer{Timeout: 3 * time.Second}).DialContext(ctx, "udp", host)
				if dialErr != nil {
					resp.VpnServerOK = false
					resp.Error = dialErr.Error()
				} else {
					pc.Close()
				}
				goto done
			}
		}
	}
done:
	writeJSON(w, http.StatusOK, resp)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// routingLabel summarises the applied routing state for the status endpoint.
func (s *Server) routingLabel() string {
	st := s.routing.Current()
	switch {
	case len(st.Policies) == 0:
		return "unmanaged"
	case st.StrictEnforcement:
		return "managed-strict"
	default:
		return "managed"
	}
}
