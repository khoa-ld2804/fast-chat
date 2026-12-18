package realtime

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

var jwtHeader = base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))

// TokenIssuer mints Centrifugo client JWTs (HS256) signed with the shared
// client.token.hmac_secret_key.
type TokenIssuer struct {
	secret []byte
	now    func() time.Time
}

// NewTokenIssuer builds an issuer for secret. Mint* methods fail on empty secret.
func NewTokenIssuer(secret string) *TokenIssuer {
	return &TokenIssuer{secret: []byte(secret), now: time.Now}
}

type connectionClaims struct {
	Sub string `json:"sub"`
	Exp int64  `json:"exp"`
}

type subscriptionClaims struct {
	Sub     string `json:"sub"`
	Channel string `json:"channel"`
	Exp     int64  `json:"exp"`
}

// ConnectionToken returns a Centrifugo connection JWT for userID and its expiry.
func (i *TokenIssuer) ConnectionToken(userID string, ttl time.Duration) (string, time.Time, error) {
	if userID == "" {
		return "", time.Time{}, errors.New("realtime token: user id is required")
	}
	exp, expiresAt, err := i.expiry(ttl)
	if err != nil {
		return "", time.Time{}, err
	}
	tok, err := i.sign(connectionClaims{Sub: userID, Exp: exp})
	if err != nil {
		return "", time.Time{}, err
	}
	return tok, expiresAt, nil
}

// SubscriptionToken returns a Centrifugo subscription JWT for userID + channel.
func (i *TokenIssuer) SubscriptionToken(userID, channel string, ttl time.Duration) (string, time.Time, error) {
	if userID == "" || channel == "" {
		return "", time.Time{}, errors.New("realtime token: user id and channel are required")
	}
	exp, expiresAt, err := i.expiry(ttl)
	if err != nil {
		return "", time.Time{}, err
	}
	tok, err := i.sign(subscriptionClaims{Sub: userID, Channel: channel, Exp: exp})
	if err != nil {
		return "", time.Time{}, err
	}
	return tok, expiresAt, nil
}

func (i *TokenIssuer) expiry(ttl time.Duration) (int64, time.Time, error) {
	if len(i.secret) == 0 {
		return 0, time.Time{}, errors.New("realtime token: signing secret is empty")
	}
	if ttl <= 0 {
		return 0, time.Time{}, errors.New("realtime token: ttl must be positive")
	}
	expiresAt := i.now().Add(ttl).Truncate(time.Second)
	return expiresAt.Unix(), expiresAt, nil
}

func (i *TokenIssuer) sign(claims any) (string, error) {
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", fmt.Errorf("realtime token: encode claims: %w", err)
	}
	signingInput := jwtHeader + "." + base64.RawURLEncoding.EncodeToString(payload)
	mac := hmac.New(sha256.New, i.secret)
	_, _ = mac.Write([]byte(signingInput))
	return signingInput + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil)), nil
}

// MintTokenSet mints a connection token plus one subscription token per channel
// using a single expiry instant, returning tokens in channel order.
func (i *TokenIssuer) MintTokenSet(userID string, channels []string, ttl time.Duration) (string, []ChannelToken, time.Time, error) {
	if userID == "" {
		return "", nil, time.Time{}, errors.New("realtime token: user id is required")
	}
	exp, expiresAt, err := i.expiry(ttl)
	if err != nil {
		return "", nil, time.Time{}, err
	}
	conn, err := i.sign(connectionClaims{Sub: userID, Exp: exp})
	if err != nil {
		return "", nil, time.Time{}, err
	}
	out := make([]ChannelToken, 0, len(channels))
	for _, ch := range channels {
		if ch == "" {
			return "", nil, time.Time{}, errors.New("realtime token: channel is required")
		}
		tok, err := i.sign(subscriptionClaims{Sub: userID, Channel: ch, Exp: exp})
		if err != nil {
			return "", nil, time.Time{}, err
		}
		out = append(out, ChannelToken{Channel: ch, Token: tok})
	}
	return conn, out, expiresAt, nil
}

// ChannelToken pairs a Centrifugo channel with its subscription JWT.
type ChannelToken struct {
	Channel string
	Token   string
}

// ParseClaims decodes a token's payload without verifying its signature. It is
// exposed for tests and frontend/tooling inspection.
func ParseClaims(token string) (map[string]any, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("malformed jwt")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, fmt.Errorf("decode jwt payload: %w", err)
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("unmarshal jwt payload: %w", err)
	}
	return out, nil
}
