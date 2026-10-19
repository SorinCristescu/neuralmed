package tray

import (
	"bytes"
	"encoding/binary"
	"image/png"
	"testing"

	"github.com/neuralmed/cnas-agent/internal/hub"
)

func TestStatusText(t *testing.T) {
	cases := map[hub.State]string{
		hub.StateConnecting: "Se reconectează…",
		hub.StateConnected:  "Conectată",
		hub.StateRevoked:    "Deconectată de administrator",
	}
	for s, want := range cases {
		if got := StatusText(FromHub(s)); got != want {
			t.Errorf("%v → %q, want %q", s, got, want)
		}
	}
	if StatusText(StatusUnpaired) != "Neasociată" {
		t.Error("unpaired text")
	}
	if StatusText(FromHub(hub.StateReplaced)) == "" {
		t.Error("replaced has no text")
	}
	if VersionLine("0.2.0") != "Versiune 0.2.0" {
		t.Error(VersionLine("0.2.0"))
	}
}

func TestIcons(t *testing.T) {
	for _, p := range [][]byte{TemplatePNG(), ColorPNG()} {
		img, err := png.Decode(bytes.NewReader(p))
		if err != nil || img.Bounds().Dx() != 32 {
			t.Fatalf("png: %v", err)
		}
	}
	ico := ICO()
	var hdr struct{ Reserved, Type, Count uint16 }
	binary.Read(bytes.NewReader(ico), binary.LittleEndian, &hdr)
	if hdr.Type != 1 || hdr.Count != 1 {
		t.Fatalf("ico header %+v", hdr)
	}
	size := binary.LittleEndian.Uint32(ico[14:18])
	off := binary.LittleEndian.Uint32(ico[18:22])
	if int(off+size) != len(ico) {
		t.Fatalf("ico size %d + offset %d != %d", size, off, len(ico))
	}
}
