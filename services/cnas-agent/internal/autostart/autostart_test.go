package autostart

import (
	"encoding/xml"
	"strings"
	"testing"
)

func TestPlist(t *testing.T) {
	exe := "/Applications/NeuralMed Agent.app/Contents/MacOS/cnas-agent & co"
	p := string(Plist(exe))
	for _, want := range []string{
		"<string>ro.neuralmed.agent</string>",
		"<key>RunAtLoad</key>\n\t<true/>",
		"<key>KeepAlive</key>",
		"<string>/Applications/NeuralMed Agent.app/Contents/MacOS/cnas-agent &amp; co</string>",
	} {
		if !strings.Contains(p, want) {
			t.Errorf("plist missing %q:\n%s", want, p)
		}
	}
	// Exactly one ProgramArguments entry: tray mode, no arguments.
	if strings.Count(p, "<string>") != 3 {
		t.Errorf("unexpected <string> count:\n%s", p)
	}
	// Well-formed XML.
	d := xml.NewDecoder(strings.NewReader(p))
	d.Strict = true
	for {
		if _, err := d.Token(); err != nil {
			if err.Error() == "EOF" {
				break
			}
			t.Fatalf("plist not well-formed: %v", err)
		}
	}
}

func TestRunValue(t *testing.T) {
	got := RunValue(`C:\Users\Ana Pop\AppData\Local\NeuralMed\Agent\cnas-agent.exe`)
	want := `"C:\Users\Ana Pop\AppData\Local\NeuralMed\Agent\cnas-agent.exe"`
	if got != want {
		t.Fatalf("RunValue = %s, want %s", got, want)
	}
	if RunValueName != "NeuralMedAgent" || RunKeyPath != `Software\Microsoft\Windows\CurrentVersion\Run` {
		t.Fatal("registry location changed")
	}
}

func TestDesktop(t *testing.T) {
	d := string(Desktop("/opt/nm/cnas-agent"))
	if !strings.Contains(d, `Exec="/opt/nm/cnas-agent"`) || !strings.HasPrefix(d, "[Desktop Entry]") {
		t.Fatal(d)
	}
}
