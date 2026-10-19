//go:build darwin

package autostart

import (
	"errors"
	"os"
	"path/filepath"
)

// Path is ~/Library/LaunchAgents/ro.neuralmed.agent.plist.
func Path() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Library", "LaunchAgents", Label+".plist"), nil
}

// Enabled reports whether a LaunchAgent exists (ours or the installer's).
func Enabled() (bool, error) {
	p, err := Path()
	if err != nil {
		return false, err
	}
	_, err = os.Stat(p)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	return err == nil, err
}

// Enable writes the LaunchAgent if none exists. It is not loaded now (that
// would start a second copy); it takes effect at the next login.
func Enable(exe string) error {
	if on, err := Enabled(); err != nil || on {
		return err
	}
	p, err := Path()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	return os.WriteFile(p, Plist(exe), 0o644)
}

// Disable removes the LaunchAgent file. A copy launchd already loaded keeps
// running until it quits or the user logs out.
func Disable() error {
	p, err := Path()
	if err != nil {
		return err
	}
	if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}
