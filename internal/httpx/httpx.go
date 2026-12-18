// Package httpx contains shared HTTP plumbing for the core server: health
// endpoints, CORS, and Connect error helpers.
package httpx

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"connectrpc.com/connect"
	chatv1 "example.com/chat/gen/go/chat/v1"
)

// Error builds a Connect error carrying a machine-readable ErrorInfo detail.
func Error(code connect.Code, reason, message string) *connect.Error {
	if message == "" {
		message = reason
	}
	err := connect.NewError(code, errors.New(message))
	if detail, derr := connect.NewErrorDetail(&chatv1.ErrorInfo{Reason: reason}); derr == nil {
		err.AddDetail(detail)
	}
	return err
}

// Options configures the core HTTP handler.
type Options struct {
	CORSOrigins []string
	// Ready is checked by GET /readyz (database ping, etc).
	Ready func(context.Context) error
	// Register mounts service handlers on the mux before wrapping.
	Register func(*http.ServeMux)
}

// New builds the root HTTP handler with health endpoints, CORS and the given
// ConnectRPC service routes.
func New(opts Options) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if opts.Ready == nil {
			writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := opts.Ready(ctx); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "not_ready", "error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
	})
	if opts.Register != nil {
		opts.Register(mux)
	}
	return WithCORS(mux, opts.CORSOrigins)
}

// WithCORS allows browser clients on the configured origins to call ConnectRPC
// with bearer tokens. Requests without an Origin header pass through unchanged.
func WithCORS(next http.Handler, origins []string) http.Handler {
	allowed := make(map[string]struct{}, len(origins))
	for _, o := range origins {
		if o = strings.TrimRight(strings.TrimSpace(o), "/"); o != "" {
			allowed[o] = struct{}{}
		}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && len(allowed) > 0 {
			if _, ok := allowed[origin]; ok {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Vary", "Origin")
				w.Header().Set("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Connect-Protocol-Version, Connect-Timeout-Ms, Grpc-Timeout, X-Grpc-Web, X-User-Agent")
				w.Header().Set("Access-Control-Expose-Headers", "Grpc-Status, Grpc-Message, Grpc-Status-Details-Bin, Connect-Error-Details-Bin")
				w.Header().Set("Access-Control-Max-Age", "600")
			}
		}
		if r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
