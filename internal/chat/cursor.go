package chat

import (
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"time"
)

const maxCursorLen = 512

var cursorMACKey = func() []byte {
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		panic("generate cursor signing key: " + err.Error())
	}
	return key
}()

type roomCursor struct {
	Version      int    `json:"v"`
	ActivityAtUs int64  `json:"at"`
	ID           string `json:"id"`
}

func encodeRoomCursor(activity time.Time, id string) string {
	payload, _ := json.Marshal(roomCursor{Version: 1, ActivityAtUs: activity.UTC().UnixMicro(), ID: id})
	mac := hmac.New(sha256.New, cursorMACKey)
	mac.Write(payload)
	return base64.RawURLEncoding.EncodeToString(payload) + "." +
		base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func decodeRoomCursor(raw string) (roomCursor, error) {
	var c roomCursor
	if raw == "" || len(raw) > maxCursorLen {
		return c, errors.New("invalid cursor length")
	}
	payloadPart, sigPart, ok := splitCursor(raw)
	if !ok {
		return c, errors.New("malformed cursor")
	}
	payload, err := base64.RawURLEncoding.DecodeString(payloadPart)
	if err != nil {
		return c, err
	}
	sig, err := base64.RawURLEncoding.DecodeString(sigPart)
	if err != nil {
		return c, err
	}
	mac := hmac.New(sha256.New, cursorMACKey)
	mac.Write(payload)
	if !hmac.Equal(sig, mac.Sum(nil)) {
		return c, errors.New("invalid cursor signature")
	}
	dec := json.NewDecoder(bytes.NewReader(payload))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&c); err != nil {
		return c, err
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return roomCursor{}, errors.New("trailing cursor data")
	}
	if c.Version != 1 || c.ActivityAtUs <= 0 || !validRoomID(c.ID) {
		return roomCursor{}, errors.New("invalid cursor fields")
	}
	return c, nil
}

func splitCursor(raw string) (payload, sig string, ok bool) {
	for i := 0; i < len(raw); i++ {
		if raw[i] == '.' {
			if i == 0 || i == len(raw)-1 {
				return "", "", false
			}
			return raw[:i], raw[i+1:], true
		}
	}
	return "", "", false
}
