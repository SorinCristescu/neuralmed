package tray

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"math"
)

const iconSize = 32

// drawMark draws the NeuralMed mark: a ring with a filled centre dot, in c
// on transparent, anti-aliased by distance.
func drawMark(c color.NRGBA) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, iconSize, iconSize))
	cx, cy := float64(iconSize)/2, float64(iconSize)/2
	for y := 0; y < iconSize; y++ {
		for x := 0; x < iconSize; x++ {
			d := math.Hypot(float64(x)+0.5-cx, float64(y)+0.5-cy)
			// ring between r=11 and r=15, dot r<6
			a := math.Max(cover(d, 11, 15), cover(d, -1, 6))
			if a > 0 {
				img.SetNRGBA(x, y, color.NRGBA{c.R, c.G, c.B, uint8(float64(c.A) * a)})
			}
		}
	}
	return img
}

// cover is the anti-aliased coverage of distance d in [lo, hi].
func cover(d, lo, hi float64) float64 {
	return clamp(d-lo+0.5) * clamp(hi-d+0.5)
}

func clamp(v float64) float64 { return math.Max(0, math.Min(1, v)) }

// TemplatePNG is the macOS template icon: black + alpha; macOS tints it for
// light and dark menu bars.
func TemplatePNG() []byte {
	var b bytes.Buffer
	_ = png.Encode(&b, drawMark(color.NRGBA{0, 0, 0, 255}))
	return b.Bytes()
}

// ColorPNG is the regular icon (Linux trays, macOS fallback).
func ColorPNG() []byte {
	var b bytes.Buffer
	_ = png.Encode(&b, drawMark(color.NRGBA{0x1f, 0x6f, 0xeb, 255}))
	return b.Bytes()
}

// ICO is a 32×32 32-bpp BMP-based .ico for the Windows notification area.
func ICO() []byte {
	img := drawMark(color.NRGBA{0x1f, 0x6f, 0xeb, 255})
	const n = iconSize
	maskRow := ((n + 31) / 32) * 4
	pixels := n * n * 4
	dibSize := 40 + pixels + maskRow*n

	var b bytes.Buffer
	w := func(v any) { _ = binary.Write(&b, binary.LittleEndian, v) }
	// ICONDIR
	w(uint16(0))
	w(uint16(1)) // type: icon
	w(uint16(1)) // count
	// ICONDIRENTRY
	b.WriteByte(n)
	b.WriteByte(n)
	b.WriteByte(0) // palette
	b.WriteByte(0) // reserved
	w(uint16(1))   // planes
	w(uint16(32))  // bpp
	w(uint32(dibSize))
	w(uint32(6 + 16))
	// BITMAPINFOHEADER (height doubled: XOR + AND masks)
	w(uint32(40))
	w(int32(n))
	w(int32(2 * n))
	w(uint16(1))
	w(uint16(32))
	w(uint32(0)) // BI_RGB
	w(uint32(pixels + maskRow*n))
	w(int32(0))
	w(int32(0))
	w(uint32(0))
	w(uint32(0))
	// XOR bitmap, bottom-up BGRA
	for y := n - 1; y >= 0; y-- {
		for x := 0; x < n; x++ {
			c := img.NRGBAAt(x, y)
			b.Write([]byte{c.B, c.G, c.R, c.A})
		}
	}
	// AND mask: all zero (alpha channel carries transparency)
	b.Write(make([]byte, maskRow*n))
	return b.Bytes()
}
