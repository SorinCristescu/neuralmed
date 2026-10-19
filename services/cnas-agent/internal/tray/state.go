// Package tray is the menu-bar / notification-area UI (§9.7).
package tray

import "github.com/neuralmed/cnas-agent/internal/hub"

// Status is what the tray's status line shows.
type Status int

const (
	StatusUnpaired Status = iota
	StatusConnected
	StatusReconnecting
	StatusRevoked
	StatusReplaced
)

// StatusText is the Romanian status line (§9.7).
func StatusText(s Status) string {
	switch s {
	case StatusUnpaired:
		return "Neasociată"
	case StatusConnected:
		return "Conectată"
	case StatusReconnecting:
		return "Se reconectează…"
	case StatusRevoked:
		return "Deconectată de administrator"
	case StatusReplaced:
		// Not in §9.7's list: another process connected with this device's
		// key (close 4409). The single-instance lock makes this rare.
		return "Oprită: altă instanță este conectată"
	}
	return ""
}

// FromHub maps a hub connection state to a tray status.
func FromHub(s hub.State) Status {
	switch s {
	case hub.StateConnected:
		return StatusConnected
	case hub.StateRevoked:
		return StatusRevoked
	case hub.StateReplaced:
		return StatusReplaced
	}
	return StatusReconnecting
}

// Tooltip is the icon tooltip for a status.
func Tooltip(s Status) string { return "NeuralMed Agent — " + StatusText(s) }

// StatusLine is the first, disabled menu item.
func StatusLine(s Status) string { return "Stare: " + StatusText(s) }

// VersionLine is the "Versiune {version}" item.
func VersionLine(v string) string { return "Versiune " + v }
