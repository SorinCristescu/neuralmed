//go:build windows

package update

import (
	"os"
	"os/exec"
)

// EnvWaitLock tells a freshly started process to wait for the
// single-instance lock instead of giving up (the old one is still exiting).
const EnvWaitLock = "NM_AGENT_WAIT_LOCK"

// Installer returns the Windows mechanic (§9.4): swap the exe and start the
// new one.
func Installer(exe string) func([]byte) error {
	return func(data []byte) error {
		return SwapAndStart(exe, data, func(path string) error {
			cmd := exec.Command(path, os.Args[1:]...)
			cmd.Env = append(os.Environ(), EnvWaitLock+"=1")
			return cmd.Start()
		})
	}
}

// Restart exits; the new process is already running.
func Restart(string) { os.Exit(0) }
