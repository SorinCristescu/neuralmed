package config

import "runtime"

// On Windows, file modes are not POSIX; the per-user profile ACL protects the
// config dir instead.
func isWindows() bool { return runtime.GOOS == "windows" }
