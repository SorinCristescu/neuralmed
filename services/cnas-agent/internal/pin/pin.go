// Package pin implements certstore.PinPrompter with a native dialog.
package pin

import (
	"context"
	"errors"
	"strings"

	"github.com/neuralmed/cnas-agent/internal/certstore"
	"github.com/neuralmed/cnas-agent/internal/dialog"
)

// Native prompts with the OS dialog (terminal fallback). It never logs the
// PIN; the caller zeroes the returned slice.
type Native struct{}

var _ certstore.PinPrompter = Native{}

// PromptPIN implements certstore.PinPrompter.
func (Native) PromptPIN(ctx context.Context, req certstore.PinRequest) ([]byte, error) {
	b, err := dialog.Password(ctx, "NeuralMed — PIN token", Text(req))
	if errors.Is(err, dialog.ErrCancelled) {
		return nil, certstore.ErrPinCancelled
	}
	if err != nil {
		return nil, err
	}
	if len(b) == 0 {
		return nil, certstore.ErrPinCancelled
	}
	return b, nil
}

// Text is the prompt body, in Romanian.
func Text(req certstore.PinRequest) string {
	var b strings.Builder
	b.WriteString("Introduceți PIN-ul token-ului")
	if req.TokenLabel != "" {
		b.WriteString(" „" + dialog.Clean(req.TokenLabel, 64) + "”")
	}
	if req.CertName != "" {
		b.WriteString(" pentru certificatul " + dialog.Clean(req.CertName, 128))
	}
	b.WriteString(".")
	if req.Warning != "" {
		b.WriteString("\n\n" + req.Warning)
	}
	return b.String()
}
