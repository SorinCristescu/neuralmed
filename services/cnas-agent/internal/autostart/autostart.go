// Package autostart toggles "start at login": a per-user LaunchAgent on
// macOS, the HKCU Run key on Windows, an XDG autostart entry on Linux. The
// installers (§9.5) create the same entries, so the toggle detects what is
// there and never adds a second one.
package autostart

import (
	"bytes"
	"encoding/xml"
	"strings"
)

// Label is the LaunchAgent label and plist file name stem (§9.5).
const Label = "ro.neuralmed.agent"

// RunValueName is the HKCU\...\Run value name (§9.5).
const RunValueName = "NeuralMedAgent"

// RunKeyPath is the Run key under HKEY_CURRENT_USER.
const RunKeyPath = `Software\Microsoft\Windows\CurrentVersion\Run`

func xmlEscape(s string) string {
	var b bytes.Buffer
	_ = xml.EscapeText(&b, []byte(s))
	return b.String()
}

// Plist is the LaunchAgent for exe: RunAtLoad, KeepAlive, no arguments
// (tray mode). KeepAlive restarts the agent unless it exits cleanly, so the
// self-updater's non-zero exit (§9.4) brings it back while "Ieșire" does not.
func Plist(exe string) []byte {
	return []byte(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>` + Label + `</string>
	<key>ProgramArguments</key>
	<array>
		<string>` + xmlEscape(exe) + `</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<dict>
		<key>SuccessfulExit</key>
		<false/>
	</dict>
	<key>ProcessType</key>
	<string>Interactive</string>
</dict>
</plist>
`)
}

// RunValue is the Run-key command line: the quoted exe, no arguments.
func RunValue(exe string) string {
	return `"` + strings.ReplaceAll(exe, `"`, ``) + `"`
}

// Desktop is the XDG autostart entry for Linux.
func Desktop(exe string) []byte {
	return []byte("[Desktop Entry]\nType=Application\nName=NeuralMed Agent\nExec=\"" +
		strings.ReplaceAll(exe, `"`, `\"`) + "\"\nX-GNOME-Autostart-enabled=true\nNoDisplay=true\n")
}
