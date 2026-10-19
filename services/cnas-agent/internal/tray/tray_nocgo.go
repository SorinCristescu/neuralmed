//go:build darwin && !cgo

package tray

import (
	"fmt"
	"os"
)

// Main needs cgo on macOS (Cocoa). Release builds always have it.
func Main(string) int {
	fmt.Fprintln(os.Stderr, "Modul pictogramă necesită un build cu cgo pe macOS. Folosiți `cnas-agent run`.")
	return 2
}
