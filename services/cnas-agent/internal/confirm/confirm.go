// Package confirm asks the physician to approve an operation. The question is
// always built locally from the certificate; only the names the App sends
// (member, practice) are interpolated, after cleaning.
package confirm

import (
	"context"
	"crypto/x509"
	"fmt"

	"github.com/neuralmed/cnas-agent/internal/dialog"
)

// Confirmer shows a yes/no question. ok=false means the user declined.
type Confirmer interface {
	Confirm(ctx context.Context, title, text string) (ok bool, err error)
}

// Native uses the OS dialog.
type Native struct{}

func (Native) Confirm(ctx context.Context, title, text string) (bool, error) {
	return dialog.Confirm(ctx, title, text)
}

// Title is the dialog title for every NeuralMed confirmation.
const Title = "NeuralMed — confirmare"

// ProveText is the protocol §5 `prove` question:
// "Dr. Ion Pop vrea să conecteze certificatul ‹subject CN› (emis de ‹issuer
// CN›, valabil până la ‹date›) la NeuralMed, cabinetul Cabinet X. Continuați?"
func ProveText(memberName, practiceName string, cert *x509.Certificate) string {
	return fmt.Sprintf("%s vrea să conecteze certificatul %s (emis de %s, valabil până la %s) la NeuralMed, cabinetul %s. Continuați?",
		orUnknown(dialog.Clean(memberName, 120)),
		orUnknown(cn(cert.Subject.CommonName, cert.Subject.String())),
		orUnknown(cn(cert.Issuer.CommonName, cert.Issuer.String())),
		cert.NotAfter.Local().Format("02.01.2006"),
		orUnknown(dialog.Clean(practiceName, 120)),
	)
}

func cn(commonName, full string) string {
	if commonName != "" {
		return dialog.Clean(commonName, 160)
	}
	return dialog.Clean(full, 160)
}

func orUnknown(s string) string {
	if s == "" {
		return "(necunoscut)"
	}
	return s
}
