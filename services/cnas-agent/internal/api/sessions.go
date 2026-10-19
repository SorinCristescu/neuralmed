package api

import (
	"context"
	"crypto/ed25519"
	"sync"
	"time"
)

// Sessions fetches and caches hub tokens for one device. It satisfies
// hub.TokenSource.
type Sessions struct {
	Client   *Client
	DeviceID string
	Key      ed25519.PrivateKey

	mu     sync.Mutex
	token  string
	expMs  int64
	hubURL string
}

// Fresh always fetches a new token from /session.
func (s *Sessions) Fresh(ctx context.Context) (token, hubURL string, err error) {
	r, err := s.Client.Session(ctx, s.DeviceID, s.Key)
	if err != nil {
		return "", "", err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.token, s.expMs = r.Token, r.ExpiresAt
	if r.HubURL != "" {
		s.hubURL = r.HubURL
	}
	return s.token, s.hubURL, nil
}

// Current returns the cached token if it has at least 15 s left, else a fresh
// one.
func (s *Sessions) Current(ctx context.Context) (string, error) {
	s.mu.Lock()
	tok, exp := s.token, s.expMs
	s.mu.Unlock()
	if tok != "" && time.UnixMilli(exp).Sub(s.Client.serverNow()) > 15*time.Second {
		return tok, nil
	}
	tok, _, err := s.Fresh(ctx)
	return tok, err
}

// SetHubURL seeds the hub URL from the saved config; /session may override it.
func (s *Sessions) SetHubURL(u string) {
	s.mu.Lock()
	s.hubURL = u
	s.mu.Unlock()
}
