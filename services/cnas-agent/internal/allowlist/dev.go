//go:build devfile

package allowlist

// devLoopback lets development builds reach https://127.0.0.1:<port> and
// https://localhost:<port>, for a local fake CNAS server.
const devLoopback = true
