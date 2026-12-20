// Package ratelimit provides an in-memory token-bucket limiter and the RPC
// policies documented in docs/10-limits-and-errors.md §3.7.
package ratelimit

import (
	"math"
	"sync"
	"time"
)

// Policy is one token bucket: a steady refill rate and maximum burst.
type Policy struct {
	RatePerSec float64
	Burst      float64
}

// Policies are declared once so handlers and the RPC interceptor share them.
var (
	SendMessagePolicy   = Policy{RatePerSec: 10, Burst: 20}
	EditDeletePolicy    = Policy{RatePerSec: 20, Burst: 40}
	ForumWritePolicy    = Policy{RatePerSec: 10, Burst: 20}
	ForumVotePolicy     = Policy{RatePerSec: 20, Burst: 40}
	DocumentWritePolicy = Policy{RatePerSec: 10, Burst: 20}
	RoomOpsPolicy       = Policy{RatePerSec: 1, Burst: 20}
	MarkReadPolicy      = Policy{RatePerSec: 10, Burst: 20}
	TypingSessionPolicy = Policy{RatePerSec: 0.5, Burst: 30}
	PreferencesPolicy   = Policy{RatePerSec: 0.5, Burst: 30}
	// Project management (docs/10 §3.7, docs/13).
	PMWritePolicy            = Policy{RatePerSec: 20, Burst: 40}
	ProjectCreatePolicy      = Policy{RatePerSec: 10.0 / 3600.0, Burst: 3}
	PMCommentPolicy          = Policy{RatePerSec: 10, Burst: 20}
	PMNotificationReadPolicy = Policy{RatePerSec: 10, Burst: 20}
)

// Guard is the narrow interface handlers use to consume a token.
type Guard interface {
	// Allow reports whether key may proceed now. When rejected, retryAfter is
	// the time until the next token is available.
	Allow(key string, p Policy) (retryAfter time.Duration, allowed bool)
}

type bucket struct {
	tokens float64
	last   time.Time
}

// Limiter is a concurrency-safe in-memory token-bucket store keyed by caller.
type Limiter struct {
	mu        sync.Mutex
	now       func() time.Time
	buckets   map[string]*bucket
	lastSweep time.Time
}

// Option configures a Limiter.
type Option func(*Limiter)

// WithClock injects the time source (tests use a controllable clock).
func WithClock(now func() time.Time) Option {
	return func(l *Limiter) {
		if now != nil {
			l.now = now
		}
	}
}

// New builds an empty limiter.
func New(opts ...Option) *Limiter {
	l := &Limiter{
		now:     time.Now,
		buckets: make(map[string]*bucket),
	}
	for _, opt := range opts {
		opt(l)
	}
	return l
}

// Allow implements Guard.
func (l *Limiter) Allow(key string, p Policy) (time.Duration, bool) {
	if p.RatePerSec <= 0 || p.Burst <= 0 {
		return 0, true
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	if l.lastSweep.IsZero() {
		l.lastSweep = now
	} else if now.Sub(l.lastSweep) >= time.Minute {
		stale := now.Add(-10 * time.Minute)
		for k, b := range l.buckets {
			if b.last.Before(stale) {
				delete(l.buckets, k)
			}
		}
		l.lastSweep = now
	}
	b, ok := l.buckets[key]
	if !ok {
		b = &bucket{tokens: p.Burst, last: now}
		l.buckets[key] = b
	} else if elapsed := now.Sub(b.last).Seconds(); elapsed > 0 {
		b.tokens = math.Min(p.Burst, b.tokens+elapsed*p.RatePerSec)
		b.last = now
	}
	if b.tokens >= 1 {
		b.tokens--
		return 0, true
	}
	missing := 1 - b.tokens
	wait := time.Duration(math.Ceil(missing / p.RatePerSec * float64(time.Second)))
	if wait < time.Millisecond {
		wait = time.Millisecond
	}
	return wait, false
}
