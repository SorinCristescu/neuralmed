// Package update is the agent's self-updater (protocol §9.3–§9.4). The App,
// its storage and TLS are untrusted: a release is installed only if it is
// signed by the compiled-in Ed25519 key, the bytes match the signed SHA-256,
// and the version is strictly newer.
package update

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"runtime"
	"strings"

	"golang.org/x/mod/semver"
)

// releaseKeyB64 is the public half of the release key (§9.3).
const releaseKeyB64 = "bUiRc1qi6L1eM5tzv/IZ8ajyWuJ096NvSMWOTQw+OFM="

// PublicKey verifies release signatures. Tests replace it.
var PublicKey = mustKey(releaseKeyB64)

func mustKey(b64 string) ed25519.PublicKey {
	b, err := base64.StdEncoding.DecodeString(b64)
	if err != nil || len(b) != ed25519.PublicKeySize {
		panic("update: bad compiled-in release key")
	}
	return ed25519.PublicKey(b)
}

// Platform is this build's platform id (§9.1), or "" when there is no
// update channel for it (e.g. Linux).
func Platform() string {
	switch runtime.GOOS {
	case "darwin":
		return "darwin-universal"
	case "windows":
		return "windows-amd64"
	}
	return ""
}

// SignedMessage is the exact byte string the release key signs:
// 'nm-agent-release\n' + platform + '\n' + version + '\n' + sha256hex.
func SignedMessage(platform, version, sha256hex string) []byte {
	return []byte("nm-agent-release\n" + platform + "\n" + version + "\n" + sha256hex)
}

// Release is the 200 body of GET /api/agent/releases/latest.
type Release struct {
	Version   string `json:"version"`
	SHA256    string `json:"sha256"`
	Signature string `json:"signature"`
	URL       string `json:"url"`
}

var (
	ErrNotNewer     = errors.New("versiunea nu este mai nouă")
	ErrBadSignature = errors.New("semnătura actualizării este invalidă")
	ErrBadHash      = errors.New("SHA-256 al actualizării nu corespunde")
)

// Newer reports whether candidate is strictly semver-greater than current.
// Both may carry a leading "v". Invalid versions are never newer.
func Newer(candidate, current string) bool {
	c, cur := canon(candidate), canon(current)
	if !semver.IsValid(c) || !semver.IsValid(cur) {
		return false
	}
	return semver.Compare(c, cur) > 0
}

func canon(v string) string {
	v = strings.TrimSpace(v)
	if !strings.HasPrefix(v, "v") {
		v = "v" + v
	}
	return v
}

// CheckSignature verifies the release signature for platform. It does not
// look at any bytes; call Verify once downloaded.
func CheckSignature(rel Release, platform string) error {
	sig, err := base64.StdEncoding.DecodeString(rel.Signature)
	if err != nil || len(sig) != ed25519.SignatureSize {
		return ErrBadSignature
	}
	sha := strings.ToLower(rel.SHA256)
	if b, err := hex.DecodeString(sha); err != nil || len(b) != sha256.Size {
		return fmt.Errorf("%w: sha256 invalid", ErrBadHash)
	}
	if !ed25519.Verify(PublicKey, SignedMessage(platform, rel.Version, sha), sig) {
		return ErrBadSignature
	}
	return nil
}

// Verify applies all three §9.3 conditions to downloaded bytes.
func Verify(rel Release, platform, current string, data []byte) error {
	if !Newer(rel.Version, current) {
		return fmt.Errorf("%w: %s ≤ %s", ErrNotNewer, rel.Version, current)
	}
	if err := CheckSignature(rel, platform); err != nil {
		return err
	}
	sum := sha256.Sum256(data)
	if hex.EncodeToString(sum[:]) != strings.ToLower(rel.SHA256) {
		return ErrBadHash
	}
	return nil
}
