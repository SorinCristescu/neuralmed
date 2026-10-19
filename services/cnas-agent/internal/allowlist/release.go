//go:build !devfile

package allowlist

// devLoopback is off in release builds: only the §5 hosts and ports.
const devLoopback = false
