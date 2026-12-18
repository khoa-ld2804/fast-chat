package auth

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/fxamacker/cbor/v2"
)

type softwarePasskey struct {
	key       *ecdsa.PrivateKey
	credID    []byte
	userID    []byte
	signCount uint32
}

var softwarePasskeys = map[string]*softwarePasskey{}

func b64u(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func makeSoftwareAttestation(optionsJSON, userID, email, displayName string) (string, error) {
	var opts struct {
		RP struct {
			ID string `json:"id"`
		} `json:"rp"`
		User struct {
			ID string `json:"id"`
		} `json:"user"`
		Challenge string `json:"challenge"`
	}
	if err := json.Unmarshal([]byte(optionsJSON), &opts); err != nil {
		return "", fmt.Errorf("parse creation options: %w", err)
	}
	if opts.RP.ID == "" || opts.Challenge == "" {
		return "", errors.New("missing rp id or challenge")
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return "", err
	}
	credID := make([]byte, 20)
	if _, err := rand.Read(credID); err != nil {
		return "", err
	}
	userHandle := []byte(userID)
	if opts.User.ID != "" {
		if raw, derr := base64.RawURLEncoding.DecodeString(opts.User.ID); derr == nil && len(raw) > 0 {
			userHandle = raw
		}
	}
	rpHash := sha256.Sum256([]byte(opts.RP.ID))
	credKey := map[int]any{
		1:  2,
		3:  -7,
		-1: 1,
		-2: key.X.FillBytes(make([]byte, 32)),
		-3: key.Y.FillBytes(make([]byte, 32)),
	}
	credKeyCBOR, err := cbor.Marshal(credKey)
	if err != nil {
		return "", err
	}
	var authData []byte
	authData = append(authData, rpHash[:]...)
	authData = append(authData, 0x45) // UP | UV | AT
	var cnt [4]byte
	binary.BigEndian.PutUint32(cnt[:], 1)
	authData = append(authData, cnt[:]...)
	authData = append(authData, make([]byte, 16)...) // AAGUID
	var idLen [2]byte
	binary.BigEndian.PutUint16(idLen[:], uint16(len(credID)))
	authData = append(authData, idLen[:]...)
	authData = append(authData, credID...)
	authData = append(authData, credKeyCBOR...)

	attObj := map[string]any{
		"fmt":      "none",
		"attStmt":  map[string]any{},
		"authData": authData,
	}
	attCBOR, err := cbor.Marshal(attObj)
	if err != nil {
		return "", err
	}
	clientData := map[string]any{
		"type":        "webauthn.create",
		"challenge":   opts.Challenge,
		"origin":      "http://localhost:5173",
		"crossOrigin": false,
	}
	clientJSON, err := json.Marshal(clientData)
	if err != nil {
		return "", err
	}
	resp := map[string]any{
		"id":    b64u(credID),
		"rawId": b64u(credID),
		"type":  "public-key",
		"response": map[string]any{
			"clientDataJSON":    b64u(clientJSON),
			"attestationObject": b64u(attCBOR),
			"transports":        []string{"internal"},
		},
		"authenticatorAttachment": "platform",
		"clientExtensionResults":  map[string]any{},
	}
	raw, err := json.Marshal(resp)
	if err != nil {
		return "", err
	}
	softwarePasskeys[b64u(credID)] = &softwarePasskey{key: key, credID: credID, userID: userHandle, signCount: 1}
	return string(raw), nil
}

func makeSoftwareAssertion(optionsJSON, credJSON, _ string) (string, error) {
	var opts struct {
		Challenge string `json:"challenge"`
		RPID      string `json:"rpId"`
	}
	if err := json.Unmarshal([]byte(optionsJSON), &opts); err != nil {
		return "", fmt.Errorf("parse assertion options: %w", err)
	}
	var cred struct {
		RawID string `json:"rawId"`
	}
	if err := json.Unmarshal([]byte(credJSON), &cred); err != nil {
		return "", fmt.Errorf("parse credential: %w", err)
	}
	pk, ok := softwarePasskeys[cred.RawID]
	if !ok {
		return "", errors.New("unknown software passkey")
	}
	rpID := opts.RPID
	if rpID == "" {
		rpID = "localhost"
	}
	rpHash := sha256.Sum256([]byte(rpID))
	pk.signCount++
	var authData []byte
	authData = append(authData, rpHash[:]...)
	authData = append(authData, 0x05) // UP | UV
	var cnt [4]byte
	binary.BigEndian.PutUint32(cnt[:], pk.signCount)
	authData = append(authData, cnt[:]...)

	clientData := map[string]any{
		"type":        "webauthn.get",
		"challenge":   opts.Challenge,
		"origin":      "http://localhost:5173",
		"crossOrigin": false,
	}
	clientJSON, err := json.Marshal(clientData)
	if err != nil {
		return "", err
	}
	clientHash := sha256.Sum256(clientJSON)
	digest := sha256.Sum256(append(append([]byte{}, authData...), clientHash[:]...))
	sig, err := ecdsa.SignASN1(rand.Reader, pk.key, digest[:])
	if err != nil {
		return "", err
	}
	resp := map[string]any{
		"id":    b64u(pk.credID),
		"rawId": b64u(pk.credID),
		"type":  "public-key",
		"response": map[string]any{
			"clientDataJSON":    b64u(clientJSON),
			"authenticatorData": b64u(authData),
			"signature":         b64u(sig),
			"userHandle":        b64u(pk.userID),
		},
		"authenticatorAttachment": "platform",
		"clientExtensionResults":  map[string]any{},
	}
	raw, err := json.Marshal(resp)
	return string(raw), err
}
