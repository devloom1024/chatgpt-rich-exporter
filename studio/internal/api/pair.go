package api

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"sync"
	"time"
)

type PairStatus string

const (
	PairPending  PairStatus = "pending"
	PairApproved PairStatus = "approved"
	PairRejected PairStatus = "rejected"
	PairExpired  PairStatus = "expired"
)

type PairRequest struct {
	ID         string     `json:"id"`
	ClientName string     `json:"clientName"`
	Origin     string     `json:"origin,omitempty"`
	Code       string     `json:"code"`
	Status     PairStatus `json:"status"`
	CreatedAt  time.Time  `json:"createdAt"`
	ExpiresAt  time.Time  `json:"expiresAt"`
	// PlainToken is returned once to the polling client after approval, then cleared.
	PlainToken string `json:"-"`
}

type PairManager struct {
	mu       sync.Mutex
	requests map[string]*PairRequest
	ttl      time.Duration
	onNew    func(PairRequest)
}

func NewPairManager(ttl time.Duration, onNew func(PairRequest)) *PairManager {
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	return &PairManager{
		requests: make(map[string]*PairRequest),
		ttl:      ttl,
		onNew:    onNew,
	}
}

func (m *PairManager) SetOnNew(fn func(PairRequest)) {
	m.mu.Lock()
	m.onNew = fn
	m.mu.Unlock()
}

func randomCode6() string {
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "000000"
	}
	return fmt.Sprintf("%06d", n.Int64())
}

func randomPairID() string {
	buf := make([]byte, 12)
	_, _ = rand.Read(buf)
	return "pair_" + hex.EncodeToString(buf)
}

func (m *PairManager) pruneLocked(now time.Time) {
	for id, req := range m.requests {
		if now.After(req.ExpiresAt) {
			if req.Status == PairPending {
				req.Status = PairExpired
			}
			// Drop entries older than 10 minutes past expiry.
			if now.After(req.ExpiresAt.Add(10 * time.Minute)) {
				delete(m.requests, id)
			}
		}
	}
}

func (m *PairManager) Create(clientName, origin string) PairRequest {
	if clientName == "" {
		clientName = "Chrome Extension"
	}
	now := time.Now().UTC()
	req := &PairRequest{
		ID:         randomPairID(),
		ClientName: clientName,
		Origin:     origin,
		Code:       randomCode6(),
		Status:     PairPending,
		CreatedAt:  now,
		ExpiresAt:  now.Add(m.ttl),
	}

	m.mu.Lock()
	m.pruneLocked(now)
	m.requests[req.ID] = req
	cb := m.onNew
	copyReq := *req
	m.mu.Unlock()

	if cb != nil {
		go cb(copyReq)
	}
	return copyReq
}

func (m *PairManager) ListPending() []PairRequest {
	now := time.Now().UTC()
	m.mu.Lock()
	defer m.mu.Unlock()
	m.pruneLocked(now)
	out := make([]PairRequest, 0)
	for _, req := range m.requests {
		if req.Status == PairPending {
			out = append(out, *req)
		}
	}
	return out
}

func (m *PairManager) Approve(id string, plainToken string) (PairRequest, error) {
	now := time.Now().UTC()
	m.mu.Lock()
	defer m.mu.Unlock()
	m.pruneLocked(now)
	req, ok := m.requests[id]
	if !ok {
		return PairRequest{}, errors.New("pair request not found")
	}
	if req.Status != PairPending {
		return *req, fmt.Errorf("pair request is %s", req.Status)
	}
	req.Status = PairApproved
	req.PlainToken = plainToken
	return *req, nil
}

func (m *PairManager) Reject(id string) (PairRequest, error) {
	now := time.Now().UTC()
	m.mu.Lock()
	defer m.mu.Unlock()
	m.pruneLocked(now)
	req, ok := m.requests[id]
	if !ok {
		return PairRequest{}, errors.New("pair request not found")
	}
	if req.Status != PairPending {
		return *req, fmt.Errorf("pair request is %s", req.Status)
	}
	req.Status = PairRejected
	return *req, nil
}

// Poll returns the current request status and consumes the one-time plain token once approved.
func (m *PairManager) Poll(id string) (PairRequest, string, bool) {
	now := time.Now().UTC()
	m.mu.Lock()
	defer m.mu.Unlock()
	m.pruneLocked(now)
	req, ok := m.requests[id]
	if !ok {
		return PairRequest{}, "", false
	}
	token := req.PlainToken
	if req.Status == PairApproved && token != "" {
		req.PlainToken = "" // Deliver once
	}
	return *req, token, true
}
