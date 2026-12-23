// service.go owns the Service type, its config wiring, shared auth validation
// constants, compile-time handler assertions, and UUIDv7 id generation. Email,
// password, session, and preference handlers live in sibling service_*.go files.
package auth

import (
	"context"
	"fmt"
	"regexp"
	"time"

	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"

	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/config"
	"example.com/chat/internal/store"
)

// resetTokenPrefix distinguishes password-reset tokens from session and recovery tokens.
const resetTokenPrefix = "ctp1_"

var (
	handleRe    = regexp.MustCompile(`^[a-z0-9_]{3,32}$`)
	requestIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	deviceIDRe  = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	// dummyPasswordHash has the same Argon2id parameters as real hashes and is
	// verified for unknown accounts to keep login timing uniform.
	dummyPasswordHash = "$argon2id$v=19$m=65536,t=3,p=2$MDEyMzQ1Njc4OWFiY2RlZg$MDEyMzQ1Njc4OWFiY2RlZmdoaWprbG1ub3BxcnN0dXY"
)

// EventPublisher is the realtime publish seam (implemented by internal/realtime).
type EventPublisher interface {
	PublishProto(ctx context.Context, channel string, data []byte) error
}

// Service implements AuthService and SessionService.
type Service struct {
	chatv1connect.UnimplementedAuthServiceHandler
	chatv1connect.UnimplementedSessionServiceHandler

	st     *store.Store
	auth   *Authenticator
	pub    EventPublisher
	now    func() time.Time
	cfg    *config.Config
	mailer *Mailer
	mfaKey []byte
	wa     *webauthn.WebAuthn
}

// NewService wires the auth/session Connect handlers with local dev defaults.
func NewService(st *store.Store, authenticator *Authenticator, pub EventPublisher) *Service {
	cfg := &config.Config{
		Env:               "development",
		PublicBaseURL:     config.DefaultPublicBaseURL,
		AppPublicURL:      config.DefaultAppPublicURL,
		SMTPHost:          config.DefaultSMTPHost,
		SMTPPort:          config.DefaultSMTPPort,
		MailFrom:          config.DefaultMailFrom,
		MFAEncKey:         config.DefaultMFAEncKey,
		WebAuthnRPID:      config.DefaultWebAuthnRPID,
		WebAuthnRPOrigins: []string{"http://localhost:5173", "http://127.0.0.1:5173"},
		WebAuthnRPName:    config.DefaultWebAuthnRPName,
	}
	svc, err := newServiceConfigured(st, authenticator, pub, cfg)
	if err != nil {
		// Defaults are valid; keep a usable service even if config was altered.
		return &Service{st: st, auth: authenticator, pub: pub, now: time.Now, cfg: cfg}
	}
	return svc
}

// NewServiceConfigured wires the auth/session handlers with runtime config.
func NewServiceConfigured(st *store.Store, authenticator *Authenticator, pub EventPublisher, cfg *config.Config) (*Service, error) {
	if cfg == nil {
		return NewService(st, authenticator, pub), nil
	}
	return newServiceConfigured(st, authenticator, pub, cfg)
}

func newServiceConfigured(st *store.Store, authenticator *Authenticator, pub EventPublisher, cfg *config.Config) (*Service, error) {
	mfaKey, err := decodeMFAKey(cfg.MFAEncKey)
	if err != nil {
		return nil, fmt.Errorf("decode MFA_ENC_KEY: %w", err)
	}
	wa, err := webauthn.New(&webauthn.Config{
		RPID:          cfg.WebAuthnRPID,
		RPDisplayName: cfg.WebAuthnRPName,
		RPOrigins:     cfg.WebAuthnRPOrigins,
	})
	if err != nil {
		return nil, fmt.Errorf("init webauthn: %w", err)
	}
	return &Service{
		st:   st,
		auth: authenticator,
		pub:  pub,
		now:  time.Now,
		cfg:  cfg,
		mailer: &Mailer{
			Host: cfg.SMTPHost,
			Port: cfg.SMTPPort,
			User: cfg.SMTPUser,
			Pass: cfg.SMTPPass,
			TLS:  cfg.SMTPTLS,
			From: cfg.MailFrom,
		},
		mfaKey: mfaKey,
		wa:     wa,
	}, nil
}

// Compile-time assertions.
var (
	_ chatv1connect.AuthServiceHandler    = (*Service)(nil)
	_ chatv1connect.SessionServiceHandler = (*Service)(nil)
)

func newUUIDv7() string {
	if id, err := uuid.NewV7(); err == nil {
		return id.String()
	}
	return uuid.NewString()
}
