// Package instance keeps one agent per user: the tray app, a LaunchAgent copy
// and a manual `run` would otherwise all connect with the same device key and
// knock each other off the hub (close 4409).
package instance

import (
	"errors"
	"os"
	"path/filepath"
	"time"
)

// ErrRunning: another agent process holds the lock.
var ErrRunning = errors.New("agentul NeuralMed rulează deja")

// Lock is a held single-instance lock. The OS releases it when the process
// exits, so a crash never leaves a stale lock.
type Lock struct{ f *os.File }

// Acquire takes dir/agent.lock. With wait > 0 it retries until the deadline
// (used after a self-update, while the old process is still exiting).
func Acquire(dir string, wait time.Duration) (*Lock, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(filepath.Join(dir, "agent.lock"), os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, err
	}
	deadline := time.Now().Add(wait)
	for {
		err = tryLock(f)
		if err == nil {
			return &Lock{f: f}, nil
		}
		if !errors.Is(err, ErrRunning) || time.Now().After(deadline) {
			f.Close()
			return nil, err
		}
		time.Sleep(250 * time.Millisecond)
	}
}

// Release frees the lock.
func (l *Lock) Release() error {
	if l == nil || l.f == nil {
		return nil
	}
	unlock(l.f)
	err := l.f.Close()
	l.f = nil
	return err
}
