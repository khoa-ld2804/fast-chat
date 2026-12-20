// Package config loads runtime configuration from environment variables.
package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config is the core process configuration. All values have local-dev defaults;
// deploy/compose.yaml overrides them with dedicated non-conflicting ports.
type Config struct {
	Env      string
	HTTPAddr string

	DatabaseURL      string
	DatabaseMaxConns int32
	AutoMigrate      bool
	AutoSeed         bool

	CentrifugoAPIURL string
	CentrifugoAPIKey string
	// CentrifugoWSURL is the browser-reachable WebSocket endpoint returned by GetRealtimeToken.
	CentrifugoWSURL string
	// CentrifugoClientTokenHMACSecret signs client connection/subscription JWTs (must match Centrifugo config).
	CentrifugoClientTokenHMACSecret string
	// CentrifugoTokenTTL is the lifetime of minted realtime tokens.
	CentrifugoTokenTTL time.Duration

	S3Endpoint       string // base URL for presigned uploads reachable by clients
	S3PublicEndpoint string // optional separate browser-facing endpoint
	S3AccessKey      string
	S3SecretKey      string
	S3Bucket         string
	S3Region         string
	S3PresignTTL     time.Duration

	PublicBaseURL string
	CORSOrigins   []string

	// Mail delivery (docs/12 §9). Local dev defaults target Mailpit on 127.0.0.1:51025.
	SMTPHost string
	SMTPPort string
	SMTPUser string
	SMTPPass string
	SMTPTLS  bool
	MailFrom string
	// AppPublicURL is the SPA origin used in verification/reset email links.
	AppPublicURL string

	// MFA TOTP secret encryption key (32 bytes hex or base64).
	MFAEncKey string
	// WebAuthn relying party configuration.
	WebAuthnRPID      string
	WebAuthnRPOrigins []string
	WebAuthnRPName    string

	// PMEnabled gates ProjectService, SearchTasks and project:<id> channels.
	PMEnabled bool
}

const (
	DefaultHTTPAddr                    = ":8080"
	DefaultDatabaseURL                 = "postgres://chat:chat@127.0.0.1:55432/chat?sslmode=disable"
	DefaultDatabaseMaxConns            = int32(50)
	DefaultCentrifugoAPIURL            = "http://127.0.0.1:58000/api"
	DefaultCentrifugoAPIKey            = "fastchat-dev-centrifugo-key"
	DefaultCentrifugoWSURL             = "ws://127.0.0.1:58000/connection/websocket"
	DefaultCentrifugoClientTokenSecret = "fastchat-dev-centrifugo-hmac-secret"
	DefaultCentrifugoTokenTTL          = 10 * time.Minute
	DefaultS3Endpoint                  = "http://127.0.0.1:59000"
	DefaultS3AccessKey                 = "fastchat-dev-rustfs"
	DefaultS3SecretKey                 = "fastchat-dev-rustfs-secret"
	DefaultPublicBaseURL               = "http://127.0.0.1:58080"
	DefaultSMTPHost                    = "127.0.0.1"
	DefaultSMTPPort                    = "51025"
	DefaultMailFrom                    = "Fast Chat <no-reply@fastchat.local>"
	DefaultAppPublicURL                = "http://localhost:5173"
	DefaultMFAEncKey                   = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
	DefaultWebAuthnRPID                = "localhost"
	DefaultWebAuthnRPOrigins           = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
	DefaultWebAuthnRPName              = "Chat"
)

// Load reads configuration from the process environment.
func Load() (Config, error) {
	return load(os.Getenv)
}

func load(getenv func(string) string) (Config, error) {
	cfg := Config{
		Env:                             envOr(getenv, "APP_ENV", "development"),
		HTTPAddr:                        envOr(getenv, "HTTP_ADDR", DefaultHTTPAddr),
		DatabaseURL:                     envOr(getenv, "DATABASE_URL", DefaultDatabaseURL),
		CentrifugoAPIURL:                strings.TrimRight(envOr(getenv, "CENTRIFUGO_API_URL", DefaultCentrifugoAPIURL), "/"),
		CentrifugoAPIKey:                envOr(getenv, "CENTRIFUGO_API_KEY", DefaultCentrifugoAPIKey),
		CentrifugoWSURL:                 envOr(getenv, "CENTRIFUGO_WS_URL", DefaultCentrifugoWSURL),
		CentrifugoClientTokenHMACSecret: envOr(getenv, "CENTRIFUGO_CLIENT_TOKEN_HMAC_SECRET", DefaultCentrifugoClientTokenSecret),
		S3Endpoint:                      strings.TrimRight(envOr(getenv, "S3_ENDPOINT", DefaultS3Endpoint), "/"),
		S3AccessKey:                     envOr(getenv, "S3_ACCESS_KEY", DefaultS3AccessKey),
		S3SecretKey:                     envOr(getenv, "S3_SECRET_KEY", DefaultS3SecretKey),
		S3Bucket:                        envOr(getenv, "S3_BUCKET", "chat-attachments"),
		S3Region:                        envOr(getenv, "S3_REGION", "us-east-1"),
		PublicBaseURL:                   strings.TrimRight(envOr(getenv, "PUBLIC_BASE_URL", DefaultPublicBaseURL), "/"),
		SMTPHost:                        envOr(getenv, "SMTP_HOST", DefaultSMTPHost),
		SMTPPort:                        envOr(getenv, "SMTP_PORT", DefaultSMTPPort),
		SMTPUser:                        envOr(getenv, "SMTP_USER", ""),
		SMTPPass:                        envOr(getenv, "SMTP_PASSWORD", envOr(getenv, "SMTP_PASS", "")),
		MailFrom:                        envOr(getenv, "MAIL_FROM", DefaultMailFrom),
		AppPublicURL:                    strings.TrimRight(envOr(getenv, "APP_PUBLIC_URL", DefaultAppPublicURL), "/"),
		MFAEncKey:                       envOr(getenv, "MFA_ENC_KEY", DefaultMFAEncKey),
		WebAuthnRPID:                    envOr(getenv, "WEBAUTHN_RP_ID", DefaultWebAuthnRPID),
		WebAuthnRPOrigins:               splitList(envOr(getenv, "WEBAUTHN_RP_ORIGINS", DefaultWebAuthnRPOrigins)),
		WebAuthnRPName:                  envOr(getenv, "WEBAUTHN_RP_NAME", DefaultWebAuthnRPName),
	}

	var err error
	if cfg.DatabaseMaxConns, err = envInt32(getenv, "DATABASE_MAX_CONNS", DefaultDatabaseMaxConns); err != nil {
		return Config{}, err
	}
	if cfg.AutoMigrate, err = envBool(getenv, "AUTO_MIGRATE", true); err != nil {
		return Config{}, err
	}
	if cfg.AutoSeed, err = envBool(getenv, "AUTO_SEED", true); err != nil {
		return Config{}, err
	}
	if cfg.SMTPTLS, err = envBool(getenv, "SMTP_TLS", false); err != nil {
		return Config{}, err
	}
	if cfg.PMEnabled, err = envBool(getenv, "PM_ENABLED", false); err != nil {
		return Config{}, err
	}
	if cfg.S3PresignTTL, err = envDuration(getenv, "S3_PRESIGN_TTL", 15*time.Minute); err != nil {
		return Config{}, err
	}
	if cfg.CentrifugoTokenTTL, err = envDuration(getenv, "CENTRIFUGO_TOKEN_TTL", DefaultCentrifugoTokenTTL); err != nil {
		return Config{}, err
	}
	cfg.S3PublicEndpoint = strings.TrimRight(envOr(getenv, "S3_PUBLIC_ENDPOINT", ""), "/")
	if cfg.S3PublicEndpoint == "" {
		cfg.S3PublicEndpoint = cfg.S3Endpoint
	}
	cfg.CORSOrigins = splitList(envOr(getenv, "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://100.117.199.126:5173,http://localhost:4173,http://127.0.0.1:4173,http://100.117.199.126:4173"))

	if err := cfg.validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func (c Config) validate() error {
	if strings.TrimSpace(c.HTTPAddr) == "" {
		return errors.New("HTTP_ADDR must not be empty")
	}
	for name, raw := range map[string]string{
		"DATABASE_URL":       c.DatabaseURL,
		"CENTRIFUGO_API_URL": c.CentrifugoAPIURL,
		"S3_ENDPOINT":        c.S3Endpoint,
		"S3_PUBLIC_ENDPOINT": c.S3PublicEndpoint,
		"PUBLIC_BASE_URL":    c.PublicBaseURL,
		"APP_PUBLIC_URL":     c.AppPublicURL,
	} {
		u, err := url.Parse(raw)
		if err != nil || u.Scheme == "" || u.Host == "" {
			return fmt.Errorf("%s must be an absolute URL", name)
		}
	}
	if u, _ := url.Parse(c.DatabaseURL); u.Scheme != "postgres" && u.Scheme != "postgresql" {
		return errors.New("DATABASE_URL must use postgres:// or postgresql://")
	}
	if c.DatabaseMaxConns < 1 || c.DatabaseMaxConns > 90 {
		return errors.New("DATABASE_MAX_CONNS must be 1..90")
	}
	if c.S3Bucket == "" {
		return errors.New("S3_BUCKET must not be empty")
	}
	if c.S3AccessKey == "" || c.S3SecretKey == "" {
		return errors.New("S3_ACCESS_KEY and S3_SECRET_KEY must not be empty")
	}
	if c.S3PresignTTL <= 0 || c.S3PresignTTL > 24*time.Hour {
		return errors.New("S3_PRESIGN_TTL must be > 0 and <= 24h")
	}
	wsURL, err := url.Parse(c.CentrifugoWSURL)
	if err != nil || (wsURL.Scheme != "ws" && wsURL.Scheme != "wss") || wsURL.Host == "" {
		return errors.New("CENTRIFUGO_WS_URL must be a ws:// or wss:// URL")
	}
	if c.CentrifugoClientTokenHMACSecret == "" {
		return errors.New("CENTRIFUGO_CLIENT_TOKEN_HMAC_SECRET must not be empty")
	}
	if c.CentrifugoTokenTTL <= 0 || c.CentrifugoTokenTTL > 15*time.Minute {
		return errors.New("CENTRIFUGO_TOKEN_TTL must be > 0 and <= 15m")
	}
	port, err := strconv.Atoi(c.SMTPPort)
	if err != nil || port < 1 || port > 65535 {
		return errors.New("SMTP_PORT must be a TCP port 1..65535")
	}
	if strings.TrimSpace(c.SMTPHost) == "" {
		return errors.New("SMTP_HOST must not be empty")
	}
	if strings.TrimSpace(c.WebAuthnRPID) == "" {
		return errors.New("WEBAUTHN_RP_ID must not be empty")
	}
	return nil
}

// IsDevelopment reports whether the process runs with development defaults.
func (c Config) IsDevelopment() bool { return c.Env == "development" || c.Env == "dev" }

func envOr(getenv func(string) string, key, fallback string) string {
	if v := strings.TrimSpace(getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envBool(getenv func(string) string, key string, fallback bool) (bool, error) {
	v := strings.TrimSpace(getenv(key))
	if v == "" {
		return fallback, nil
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return false, fmt.Errorf("%s must be a boolean: %w", key, err)
	}
	return b, nil
}

func envInt32(getenv func(string) string, key string, fallback int32) (int32, error) {
	v := strings.TrimSpace(getenv(key))
	if v == "" {
		return fallback, nil
	}
	n, err := strconv.ParseInt(v, 10, 32)
	if err != nil {
		return 0, fmt.Errorf("%s must be an integer: %w", key, err)
	}
	return int32(n), nil
}

func envDuration(getenv func(string) string, key string, fallback time.Duration) (time.Duration, error) {
	v := strings.TrimSpace(getenv(key))
	if v == "" {
		return fallback, nil
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		return 0, fmt.Errorf("%s must be a duration: %w", key, err)
	}
	return d, nil
}

func splitList(raw string) []string {
	var out []string
	for _, part := range strings.Split(raw, ",") {
		if p := strings.TrimSpace(part); p != "" {
			out = append(out, p)
		}
	}
	return out
}
