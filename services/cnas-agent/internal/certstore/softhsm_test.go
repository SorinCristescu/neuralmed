//go:build cgo

package certstore

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/asn1"
	"math/big"
	"os"
	"path/filepath"
	"testing"

	"github.com/miekg/pkcs11"

	"github.com/neuralmed/cnas-agent/internal/testpki"
)

// TestSoftHSM runs the real PKCS#11 path against SoftHSM2 when
// SOFTHSM2_MODULE points at libsofthsm2.so/.dylib. Skipped otherwise.
func TestSoftHSM(t *testing.T) {
	mod := os.Getenv("SOFTHSM2_MODULE")
	if mod == "" {
		t.Skip("SOFTHSM2_MODULE not set")
	}
	dir := t.TempDir()
	tokens := filepath.Join(dir, "tokens")
	os.MkdirAll(tokens, 0o700)
	conf := filepath.Join(dir, "softhsm2.conf")
	os.WriteFile(conf, []byte("directories.tokendir = "+tokens+"\nobjectstore.backend = file\nlog.level = ERROR\n"), 0o600)
	t.Setenv("SOFTHSM2_CONF", conf)

	p := pkcs11.New(mod)
	if p == nil {
		t.Fatalf("cannot load %s", mod)
	}
	must(t, p.Initialize())
	slots, err := p.GetSlotList(true)
	must(t, err)
	must(t, p.InitToken(slots[0], "so-pin", "nm-test"))
	slots, err = p.GetSlotList(true)
	must(t, err)
	var slot uint
	for _, s := range slots {
		if ti, _ := p.GetTokenInfo(s); ti.Flags&pkcs11.CKF_TOKEN_INITIALIZED != 0 {
			slot = s
		}
	}
	sh, err := p.OpenSession(slot, pkcs11.CKF_SERIAL_SESSION|pkcs11.CKF_RW_SESSION)
	must(t, err)
	must(t, p.Login(sh, pkcs11.CKU_SO, "so-pin"))
	must(t, p.InitPIN(sh, "1234"))
	must(t, p.Logout(sh))
	must(t, p.Login(sh, pkcs11.CKU_USER, "1234"))

	// RSA 2048, id 01.
	rpub, _, err := p.GenerateKeyPair(sh, []*pkcs11.Mechanism{pkcs11.NewMechanism(pkcs11.CKM_RSA_PKCS_KEY_PAIR_GEN, nil)},
		[]*pkcs11.Attribute{
			pkcs11.NewAttribute(pkcs11.CKA_TOKEN, true), pkcs11.NewAttribute(pkcs11.CKA_VERIFY, true),
			pkcs11.NewAttribute(pkcs11.CKA_MODULUS_BITS, 2048), pkcs11.NewAttribute(pkcs11.CKA_PUBLIC_EXPONENT, []byte{1, 0, 1}),
			pkcs11.NewAttribute(pkcs11.CKA_ID, []byte{1}),
		},
		[]*pkcs11.Attribute{
			pkcs11.NewAttribute(pkcs11.CKA_TOKEN, true), pkcs11.NewAttribute(pkcs11.CKA_PRIVATE, true),
			pkcs11.NewAttribute(pkcs11.CKA_SIGN, true), pkcs11.NewAttribute(pkcs11.CKA_ID, []byte{1}),
		})
	must(t, err)
	a, err := p.GetAttributeValue(sh, rpub, []*pkcs11.Attribute{pkcs11.NewAttribute(pkcs11.CKA_MODULUS, nil), pkcs11.NewAttribute(pkcs11.CKA_PUBLIC_EXPONENT, nil)})
	must(t, err)
	rsaPub := &rsa.PublicKey{N: new(big.Int).SetBytes(a[0].Value), E: int(new(big.Int).SetBytes(a[1].Value).Int64())}

	// EC P-256, id 02.
	p256, _ := asn1.Marshal(asn1.ObjectIdentifier{1, 2, 840, 10045, 3, 1, 7})
	epub, _, err := p.GenerateKeyPair(sh, []*pkcs11.Mechanism{pkcs11.NewMechanism(pkcs11.CKM_EC_KEY_PAIR_GEN, nil)},
		[]*pkcs11.Attribute{
			pkcs11.NewAttribute(pkcs11.CKA_TOKEN, true), pkcs11.NewAttribute(pkcs11.CKA_VERIFY, true),
			pkcs11.NewAttribute(pkcs11.CKA_EC_PARAMS, p256), pkcs11.NewAttribute(pkcs11.CKA_ID, []byte{2}),
		},
		[]*pkcs11.Attribute{
			pkcs11.NewAttribute(pkcs11.CKA_TOKEN, true), pkcs11.NewAttribute(pkcs11.CKA_PRIVATE, true),
			pkcs11.NewAttribute(pkcs11.CKA_SIGN, true), pkcs11.NewAttribute(pkcs11.CKA_ID, []byte{2}),
		})
	must(t, err)
	a, err = p.GetAttributeValue(sh, epub, []*pkcs11.Attribute{pkcs11.NewAttribute(pkcs11.CKA_EC_POINT, nil)})
	must(t, err)
	var point []byte
	if _, err := asn1.Unmarshal(a[0].Value, &point); err != nil {
		t.Fatal(err)
	}
	ecPub, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), point)
	must(t, err)

	for i, pub := range []crypto.PublicKey{rsaPub, ecPub} {
		der := testpki.Cert("SOFTHSM "+string(rune('A'+i)), pub)
		parsed, err := x509.ParseCertificate(der)
		must(t, err)
		_, err = p.CreateObject(sh, []*pkcs11.Attribute{
			pkcs11.NewAttribute(pkcs11.CKA_CLASS, pkcs11.CKO_CERTIFICATE),
			pkcs11.NewAttribute(pkcs11.CKA_CERTIFICATE_TYPE, pkcs11.CKC_X_509),
			pkcs11.NewAttribute(pkcs11.CKA_TOKEN, true),
			pkcs11.NewAttribute(pkcs11.CKA_VALUE, der),
			pkcs11.NewAttribute(pkcs11.CKA_SUBJECT, parsed.RawSubject),
			pkcs11.NewAttribute(pkcs11.CKA_ID, []byte{byte(i + 1)}),
		})
		must(t, err)
	}
	p.Logout(sh)
	p.CloseSession(sh)

	pp := &recPin{pin: "1234"}
	s, err := OpenPKCS11([]string{mod}, pp, nil)
	must(t, err)
	defer s.Close()
	certs, err := s.List(context.Background())
	must(t, err)
	if len(certs) != 2 {
		t.Fatalf("List = %d certs, want 2", len(certs))
	}
	for _, c := range certs {
		sg, _, err := s.Signer(context.Background(), c.Thumbprint)
		must(t, err)
		d := sha256.Sum256([]byte("nm-cert-proof\njob\nchallenge"))
		sig, err := sg.Sign(rand.Reader, d[:], crypto.SHA256)
		must(t, err)
		switch pub := c.X509.PublicKey.(type) {
		case *rsa.PublicKey:
			must(t, rsa.VerifyPKCS1v15(pub, crypto.SHA256, d[:], sig))
		case *ecdsa.PublicKey:
			if !ecdsa.VerifyASN1(pub, d[:], sig) {
				t.Fatal("ECDSA signature from SoftHSM does not verify")
			}
		}
	}
	// Both keys live on one token: the login is reused (§10.4).
	if len(pp.reqs) != 1 {
		t.Fatalf("PIN prompts = %d, want 1", len(pp.reqs))
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
