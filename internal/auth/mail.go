package auth

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"fmt"
	"log/slog"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"
)

// Mailer sends transactional auth email through SMTP (Mailpit in dev).
type Mailer struct {
	Host string
	Port string
	User string
	Pass string
	TLS  bool
	From string
}

func (m Mailer) enabled() bool {
	return strings.TrimSpace(m.Host) != "" && strings.TrimSpace(m.Port) != ""
}

// Send delivers one plain-text email. It returns an error on SMTP failure.
func (m Mailer) Send(ctx context.Context, to, subject, body string) error {
	if !m.enabled() {
		return fmt.Errorf("smtp not configured")
	}
	fromAddr := m.From
	if parsed, err := mail.ParseAddress(m.From); err == nil {
		fromAddr = parsed.Address
	}
	msg := buildPlainMessage(m.From, to, subject, body)
	addr := net.JoinHostPort(m.Host, m.Port)
	dialer := &net.Dialer{Timeout: 3 * time.Second}
	var conn net.Conn
	var err error
	if m.TLS {
		conn, err = tls.DialWithDialer(dialer, "tcp", addr, &tls.Config{ServerName: m.Host, MinVersion: tls.VersionTLS12})
	} else {
		conn, err = dialer.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return fmt.Errorf("smtp dial: %w", err)
	}
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
	c, err := smtp.NewClient(conn, m.Host)
	if err != nil {
		_ = conn.Close()
		return fmt.Errorf("smtp client: %w", err)
	}
	defer c.Close() //nolint:errcheck
	if err := c.Hello("localhost"); err != nil {
		return fmt.Errorf("smtp hello: %w", err)
	}
	if !m.TLS {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(&tls.Config{ServerName: m.Host, MinVersion: tls.VersionTLS12}); err != nil {
				return fmt.Errorf("smtp starttls: %w", err)
			}
		}
	}
	if m.User != "" {
		auth := smtp.PlainAuth("", m.User, m.Pass, m.Host)
		if err := c.Auth(auth); err != nil {
			return fmt.Errorf("smtp auth: %w", err)
		}
	}
	if err := c.Mail(fromAddr); err != nil {
		return fmt.Errorf("smtp mail from: %w", err)
	}
	if err := c.Rcpt(to); err != nil {
		return fmt.Errorf("smtp rcpt to: %w", err)
	}
	w, err := c.Data()
	if err != nil {
		return fmt.Errorf("smtp data: %w", err)
	}
	if _, err := w.Write([]byte(msg)); err != nil {
		_ = w.Close()
		return fmt.Errorf("smtp write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp close data: %w", err)
	}
	return c.Quit()
}

func buildPlainMessage(from, to, subject, body string) string {
	headers := []string{
		"From: " + sanitizeHeader(from),
		"To: " + sanitizeHeader(to),
		"Subject: " + sanitizeHeader(subject),
		"MIME-Version: 1.0",
		"Content-Type: text/plain; charset=UTF-8",
		"Content-Transfer-Encoding: 8bit",
		"Date: " + time.Now().UTC().Format(time.RFC1123Z),
	}
	return strings.Join(headers, "\r\n") + "\r\n\r\n" + strings.ReplaceAll(body, "\n", "\r\n")
}

func sanitizeHeader(v string) string {
	v = strings.ReplaceAll(v, "\r", "")
	return strings.ReplaceAll(v, "\n", "")
}

func (s *Service) sendMailBestEffort(ctx context.Context, to, subject, body string) {
	if s.mailer == nil {
		return
	}
	if err := s.mailer.Send(ctx, to, subject, body); err != nil {
		// Never log tokens or message bodies.
		slog.Warn("auth email send failed", "error", err, "template", subject)
	}
}

func (s *Service) sendSecurityNotice(ctx context.Context, userID, event string) {
	var email string
	if err := s.st.DB().QueryRow(ctx, `SELECT email FROM users WHERE id = $1`, userID).Scan(&email); err != nil || email == "" {
		return
	}
	subject := "Chat security notice"
	body := "A security-sensitive change was made to your Chat account (" + event + ").\n\n" +
		"If this was not you, reset your password immediately and review your active sessions.\n"
	s.sendMailBestEffort(ctx, email, subject, body)
}

func newRawToken(prefix string) (string, []byte, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", nil, fmt.Errorf("generate token: %w", err)
	}
	token := prefix + base64.RawURLEncoding.EncodeToString(raw)
	return token, HashToken(token), nil
}

func emailLink(base, path, token, extraQuery string) string {
	u := strings.TrimRight(base, "/") + path
	sep := "#token=" + token
	if extraQuery != "" {
		sep += "&" + extraQuery
	}
	return u + sep
}
