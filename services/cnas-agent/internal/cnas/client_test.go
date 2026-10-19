package cnas

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/neuralmed/cnas-agent/internal/testpki"
)

type fixture struct {
	srv       *httptest.Server
	client    *Client
	id        Identity
	validator atomic.Int32
	calls     atomic.Int32
}

func allowAny(raw string) (*url.URL, error) { return url.Parse(raw) }

func identity(t *testing.T, ca *testpki.Authority) Identity {
	k := testpki.RSAKey()
	cert, err := x509.ParseCertificate(ca.IssueClient("POP ION", &k.PublicKey))
	if err != nil {
		t.Fatal(err)
	}
	return Identity{Cert: cert, Signer: k, Username: "12345678_CJ", Licence: "AB012-C345-D678-E910"}
}

// newFixture serves /OCSP/validator and /svc over TLS that requires and
// verifies a client certificate from ca.
func newFixture(t *testing.T, svc http.HandlerFunc, tokens ...string) *fixture {
	t.Helper()
	ca := testpki.NewCA()
	f := &fixture{}
	mux := http.NewServeMux()
	mux.HandleFunc("/OCSP/validator", func(w http.ResponseWriter, r *http.Request) {
		n := int(f.validator.Add(1))
		u, p, ok := r.BasicAuth()
		if !ok || u != "12345678_CJ" || p != "AB012-C345-D678-E910" || r.URL.Query().Get("username") != "12345678_CJ" {
			w.WriteHeader(401)
			return
		}
		if r.Proto != "HTTP/1.0" {
			t.Errorf("validator proto %s", r.Proto)
		}
		w.Header().Set("OSCP_RESPONSE", tokens[min(n, len(tokens))-1])
	})
	mux.HandleFunc("/svc", func(w http.ResponseWriter, r *http.Request) {
		f.calls.Add(1)
		svc(w, r)
	})
	f.srv = httptest.NewUnstartedServer(mux)
	f.srv.TLS = &tls.Config{ClientAuth: tls.RequireAndVerifyClientCert, ClientCAs: ca.Pool()}
	f.srv.StartTLS()
	t.Cleanup(f.srv.Close)
	roots := x509.NewCertPool()
	roots.AddCert(f.srv.Certificate())
	f.client = &Client{Opts: Options{RootCAs: roots}, Allow: allowAny}
	f.id = identity(t, ca)
	return f
}

func (f *fixture) call(ctx context.Context) (*Result, error) {
	return f.client.Call(ctx, f.id, f.srv.URL+"/OCSP/validator", f.srv.URL+"/svc", []byte("<soap>CNP 1234567890123</soap>"))
}

func TestTokenHeadersAndHTTP10(t *testing.T) {
	f := newFixture(t, func(w http.ResponseWriter, r *http.Request) {
		u, p, _ := r.BasicAuth()
		checks := map[string]bool{
			"proto HTTP/1.0":   r.Proto == "HTTP/1.0",
			"basic":            u == "12345678_CJ" && p == "AB012-C345-D678-E910",
			"OSCP_RESPONSE":    r.Header.Get("OSCP_RESPONSE") == "tok-1",
			`SOAPAction ""`:    r.Header.Get("SOAPAction") == `""`,
			"content type":     r.Header.Get("Content-Type") == "text/xml; charset=utf-8",
			"no Expect":        r.Header.Get("Expect") == "",
			"Connection close": strings.EqualFold(r.Header.Get("Connection"), "close"),
			"client cert":      len(r.TLS.PeerCertificates) == 1 && r.TLS.PeerCertificates[0].Subject.CommonName == "POP ION",
			"tls 1.2":          r.TLS.Version == tls.VersionTLS12,
		}
		for name, ok := range checks {
			if !ok {
				t.Errorf("request check failed: %s (%+v)", name, r.Header)
			}
		}
		w.Header().Set("Content-Type", "text/xml;charset=UTF-8")
		w.Write([]byte("<ok/>"))
	}, "tok-1")
	for i := 0; i < 2; i++ {
		res, err := f.call(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		if res.Response.Status != 200 || string(res.Response.Body) != "<ok/>" || res.TokenRefreshed {
			t.Fatalf("result %+v", res.Response)
		}
	}
	if f.validator.Load() != 1 {
		t.Fatalf("validator hits = %d, want 1 (token cached per host+username)", f.validator.Load())
	}
}

func TestRetryOnceOn401(t *testing.T) {
	f := newFixture(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("OSCP_RESPONSE") != "tok-2" {
			w.WriteHeader(401)
			return
		}
		w.Write([]byte("<ok/>"))
	}, "tok-1", "tok-2")
	res, err := f.call(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if res.Response.Status != 200 || !res.TokenRefreshed || f.validator.Load() != 2 || f.calls.Load() != 2 {
		t.Fatalf("status %d refreshed %v validator %d calls %d", res.Response.Status, res.TokenRefreshed, f.validator.Load(), f.calls.Load())
	}
}

func TestRetryOnlyOnce(t *testing.T) {
	f := newFixture(t, func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(401) }, "tok-1", "tok-2", "tok-3")
	res, err := f.call(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if res.Response.Status != 401 || f.calls.Load() != 2 {
		t.Fatalf("status %d calls %d, want 401 after exactly 2", res.Response.Status, f.calls.Load())
	}
}

func TestBodyCap(t *testing.T) {
	f := newFixture(t, func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(strings.Repeat("x", MaxBody+1)))
	}, "tok-1")
	_, err := f.call(context.Background())
	if !errors.Is(err, ErrBodyTooLarge) || TransportCode(err) != "too_large" {
		t.Fatalf("want too_large, got %v", err)
	}
	// Exactly at the cap is fine.
	f2 := newFixture(t, func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(strings.Repeat("x", MaxBody)))
	}, "tok-1")
	if res, err := f2.call(context.Background()); err != nil || len(res.Response.Body) != MaxBody {
		t.Fatalf("at cap: %v", err)
	}
}

func TestTimeout(t *testing.T) {
	f := newFixture(t, func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(2 * time.Second)
	}, "tok-1")
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	start := time.Now()
	_, err := f.call(ctx)
	if err == nil || TransportCode(err) != "timeout" {
		t.Fatalf("want timeout, got %v (%s)", err, TransportCode(err))
	}
	if time.Since(start) > time.Second {
		t.Fatal("timeout not enforced")
	}
}

func TestMissingTokenHeader(t *testing.T) {
	f := newFixture(t, func(w http.ResponseWriter, r *http.Request) {}, "")
	if _, err := f.call(context.Background()); !errors.Is(err, ErrNoToken) {
		t.Fatalf("want ErrNoToken, got %v", err)
	}
}

func TestServerCertVerified(t *testing.T) {
	f := newFixture(t, func(w http.ResponseWriter, r *http.Request) {}, "tok-1")
	f.client.Opts.RootCAs = x509.NewCertPool() // does not trust the server
	_, err := f.call(context.Background())
	if err == nil || TransportCode(err) != "tls" {
		t.Fatalf("want tls error, got %v", err)
	}
}

func TestRealAllowlistRefuses(t *testing.T) {
	c := &Client{}
	id := identity(t, testpki.NewCA())
	for _, u := range []string{"https://evil.example/svc", "https://www.siui.ro:8443/x", "http://www.siui.ro/x"} {
		if _, err := c.Call(context.Background(), id, "https://www.siui.ro/OCSP/validator", u, nil); err == nil {
			t.Errorf("%s allowed", u)
		}
		if _, err := c.Call(context.Background(), id, u, "https://www.siui.ro/svc", nil); err == nil {
			t.Errorf("ocsp %s allowed", u)
		}
	}
}

func TestNonRSARefused(t *testing.T) {
	ca := testpki.NewCA()
	k := testpki.ECKey()
	cert, _ := x509.ParseCertificate(ca.IssueClient("EC", k.Public()))
	c := &Client{Allow: allowAny}
	_, err := c.FetchToken(context.Background(), Identity{Cert: cert, Signer: k, Username: "u"}, "https://127.0.0.1:1/OCSP/validator")
	if !errors.Is(err, ErrNotRSA) {
		t.Fatalf("got %v", err)
	}
}

// rawServer is a hand-written TLS server: it captures the exact request line
// and answers with a chunked HTTP/1.1 response (which CNAS should not send,
// but the client must cope).
func TestRawRequestLineAndChunked(t *testing.T) {
	ca := testpki.NewCA()
	srvTLS := httptest.NewUnstartedServer(nil)
	srvTLS.StartTLS() // only to borrow a server certificate
	cert := srvTLS.TLS.Certificates[0]
	roots := x509.NewCertPool()
	roots.AddCert(srvTLS.Certificate())
	srvTLS.Close()

	ln, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{
		Certificates: []tls.Certificate{cert}, ClientAuth: tls.RequireAndVerifyClientCert, ClientCAs: ca.Pool(),
	})
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	lines := make(chan string, 1)
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		br := bufio.NewReader(conn)
		first, _ := br.ReadString('\n')
		lines <- first
		for { // headers
			l, err := br.ReadString('\n')
			if err != nil || l == "\r\n" {
				break
			}
		}
		conn.Write([]byte("HTTP/1.1 200 OK\r\nContent-Type: text/xml\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n"))
	}()
	c := &Client{Opts: Options{RootCAs: roots}, Allow: allowAny}
	id := identity(t, ca)
	u, _ := url.Parse("https://" + ln.Addr().String() + "/svapntws/services/SiuiInsuredWS?x=1")
	resp, err := c.do(context.Background(), id, http.MethodGet, u, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if l := <-lines; l != "GET /svapntws/services/SiuiInsuredWS?x=1 HTTP/1.0\r\n" {
		t.Fatalf("request line %q", l)
	}
	if string(resp.Body) != "hello world" {
		t.Fatalf("chunked body %q", resp.Body)
	}
}

func TestReadUntilClose(t *testing.T) {
	ca := testpki.NewCA()
	tmp := httptest.NewUnstartedServer(nil)
	tmp.StartTLS()
	cert := tmp.TLS.Certificates[0]
	roots := x509.NewCertPool()
	roots.AddCert(tmp.Certificate())
	tmp.Close()
	ln, _ := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{cert}, ClientAuth: tls.RequireAndVerifyClientCert, ClientCAs: ca.Pool()})
	defer ln.Close()
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		br := bufio.NewReader(conn)
		for {
			l, err := br.ReadString('\n')
			if err != nil || l == "\r\n" {
				break
			}
		}
		conn.Write([]byte("HTTP/1.0 200 OK\r\nContent-Type: text/xml\r\n\r\n<no-length/>"))
		conn.Close()
	}()
	c := &Client{Opts: Options{RootCAs: roots}, Allow: allowAny}
	u, _ := url.Parse("https://" + ln.Addr().String() + "/x")
	resp, err := c.do(context.Background(), identity(t, ca), http.MethodGet, u, nil, nil)
	if err != nil || string(resp.Body) != "<no-length/>" {
		t.Fatalf("%v %+v", err, resp)
	}
}
