//go:build !windows

package update

import (
	"os"
	"syscall"
)

// LaunchdLabel is the LaunchAgent label (§9.5).
const LaunchdLabel = "ro.neuralmed.agent"

// ExitRestart is the exit status that asks launchd to restart us. Any
// non-zero status works with both KeepAlive=true and
// KeepAlive={SuccessfulExit=false}.
const ExitRestart = 75

// Installer returns the platform install step for exe.
func Installer(exe string) func([]byte) error {
	return func(data []byte) error { return ReplaceInPlace(exe, data) }
}

// Restart starts the new binary. Under launchd (§9.4) we just exit and
// KeepAlive restarts us; run by hand, we exec the new binary in place. The
// single-instance lock is close-on-exec, so the new image can take it.
func Restart(exe string) {
	if os.Getenv("XPC_SERVICE_NAME") == LaunchdLabel {
		os.Exit(ExitRestart)
	}
	if err := syscall.Exec(exe, os.Args, os.Environ()); err != nil {
		os.Exit(ExitRestart)
	}
}

// EnvWaitLock tells a freshly started process to wait for the
// single-instance lock instead of giving up.
const EnvWaitLock = "NM_AGENT_WAIT_LOCK"
