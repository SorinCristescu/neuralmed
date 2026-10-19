//go:build !darwin && !windows

package autostart

import (
	"errors"
	"os"
	"path/filepath"
)

func path() (string, error) {
	d, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(d, "autostart", "neuralmed-agent.desktop"), nil
}

// Enabled reports whether the XDG autostart entry exists.
func Enabled() (bool, error) {
	p, err := path()
	if err != nil {
		return false, err
	}
	_, err = os.Stat(p)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	return err == nil, err
}

// Enable writes the entry if missing.
func Enable(exe string) error {
	if on, err := Enabled(); err != nil || on {
		return err
	}
	p, err := path()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	return os.WriteFile(p, Desktop(exe), 0o644)
}

// Disable removes the entry.
func Disable() error {
	p, err := path()
	if err != nil {
		return err
	}
	if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}
