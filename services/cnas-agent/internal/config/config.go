// Package config stores the agent's pairing state in the user config dir:
// config.json ({app, deviceId, hubUrl}) and the Ed25519 device key. Both files
// are written with mode 0600 inside a 0700 directory.
package config

import (
	"crypto/ed25519"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const (
	configFile  = "config.json"
	keyFile     = "device.key"
	licenceFile = "cnas-licence"
)

// DefaultApp is the App URL the tray pairs with, set at build time (§9.6):
// -ldflags "-X github.com/neuralmed/cnas-agent/internal/config.DefaultApp=https://…".
// Empty in dev builds; the tray then asks for the URL.
var DefaultApp = ""

// ErrNotPaired is returned when no config/key exists yet.
var ErrNotPaired = errors.New("agentul nu este asociat; rulați: cnas-agent pair <COD> --app <url>")

// Config is the persisted pairing state.
type Config struct {
	App      string `json:"app"`
	DeviceID string `json:"deviceId"`
	HubURL   string `json:"hubUrl"`
	// PKCS11Modules overrides the default PKCS#11 module candidates.
	PKCS11Modules []string `json:"pkcs11Modules,omitempty"`
	// TLSMin lowers the CNAS TLS minimum: "1.0", "1.1" or "1.2" (default).
	TLSMin string `json:"tlsMin,omitempty"`
}

// Dir is the agent's config directory.
type Dir string

// DefaultDir returns $NM_AGENT_CONFIG_DIR, or os.UserConfigDir()/NeuralMed/agent.
func DefaultDir() (Dir, error) {
	if d := os.Getenv("NM_AGENT_CONFIG_DIR"); d != "" {
		return Dir(d), nil
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return Dir(filepath.Join(base, "NeuralMed", "agent")), nil
}

func (d Dir) path(name string) string { return filepath.Join(string(d), name) }

// Load reads config.json. Returns ErrNotPaired if missing.
func (d Dir) Load() (*Config, error) {
	b, err := os.ReadFile(d.path(configFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotPaired
	}
	if err != nil {
		return nil, err
	}
	var c Config
	if err := json.Unmarshal(b, &c); err != nil {
		return nil, fmt.Errorf("config.json: %w", err)
	}
	if c.App == "" || c.DeviceID == "" {
		return nil, ErrNotPaired
	}
	return &c, nil
}

// Save writes config.json atomically with mode 0600.
func (d Dir) Save(c *Config) error {
	b, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	return d.writeFile(configFile, b)
}

// SaveKey writes the Ed25519 private key (PKCS#8 PEM) with mode 0600.
func (d Dir) SaveKey(k ed25519.PrivateKey) error {
	der, err := x509.MarshalPKCS8PrivateKey(k)
	if err != nil {
		return err
	}
	return d.writeFile(keyFile, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

// LoadKey reads the Ed25519 private key.
func (d Dir) LoadKey() (ed25519.PrivateKey, error) {
	b, err := os.ReadFile(d.path(keyFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotPaired
	}
	if err != nil {
		return nil, err
	}
	blk, _ := pem.Decode(b)
	if blk == nil || blk.Type != "PRIVATE KEY" {
		return nil, errors.New("device.key: not a PKCS#8 PEM key")
	}
	k, err := x509.ParsePKCS8PrivateKey(blk.Bytes)
	if err != nil {
		return nil, fmt.Errorf("device.key: %w", err)
	}
	ek, ok := k.(ed25519.PrivateKey)
	if !ok {
		return nil, errors.New("device.key: not an Ed25519 key")
	}
	return ek, nil
}

// ErrNoLicence: no CAS licence key is set on this computer.
var ErrNoLicence = errors.New("nu este setată cheia de activare CAS")

// SaveLicence stores the cabinet's CAS licence key (0600). It is the CNAS
// Basic-auth password: never logged, never sent to the App.
func (d Dir) SaveLicence(key string) error {
	key = strings.TrimSpace(key)
	if key == "" || len(key) > 128 || strings.ContainsAny(key, "\r\n") {
		return errors.New("cheie de activare invalidă")
	}
	return d.writeFile(licenceFile, []byte(key))
}

// LoadLicence returns the licence key or ErrNoLicence.
func (d Dir) LoadLicence() (string, error) {
	b, err := os.ReadFile(d.path(licenceFile))
	if errors.Is(err, os.ErrNotExist) {
		return "", ErrNoLicence
	}
	if err != nil {
		return "", err
	}
	k := strings.TrimSpace(string(b))
	if k == "" {
		return "", ErrNoLicence
	}
	return k, nil
}

// HasLicence reports whether a licence key is set.
func (d Dir) HasLicence() bool {
	_, err := d.LoadLicence()
	return err == nil
}

// RemoveLicence deletes the licence key.
func (d Dir) RemoveLicence() error {
	if err := os.Remove(d.path(licenceFile)); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}

// Remove deletes config and key. Missing files are not an error.
func (d Dir) Remove() error {
	var errs []error
	for _, n := range []string{configFile, keyFile} {
		if err := os.Remove(d.path(n)); err != nil && !errors.Is(err, os.ErrNotExist) {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

func (d Dir) writeFile(name string, data []byte) error {
	if err := os.MkdirAll(string(d), 0o700); err != nil {
		return err
	}
	f, err := os.CreateTemp(string(d), "."+name+".*")
	if err != nil {
		return err
	}
	tmp := f.Name()
	defer os.Remove(tmp) // no-op after a successful rename
	if err := f.Chmod(0o600); err != nil && !isWindows() {
		f.Close()
		return err
	}
	if _, err := f.Write(data); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, d.path(name))
}
