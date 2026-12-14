package engine

import (
	"path/filepath"
	"testing"
	"time"
)

func TestLiveDailyCounters(t *testing.T) {
	m := New("", t.TempDir())
	defer m.Close()
	if err := m.openHistory(); err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	close(done)
	s := &session{done: done, bucket: bucket{ledger: m.ledger, minute: time.Now().Unix() / 60, rx: 11, tx: 22}}
	m.current = s
	for i := 0; i < 2; i++ {
		v := m.Status()
		if v.Today != 33 || v.Totals.RX != 11 || v.Totals.TX != 22 {
			t.Fatal(v)
		}
		if err := s.bucket.flush(); err != nil {
			t.Fatal(err)
		}
	}
	if err := m.ResetTraffic(); err != nil {
		t.Fatal(err)
	}
	if v := m.Status(); v.Today != 0 || v.Totals.RX != 0 {
		t.Fatal(v)
	}
}

func TestWatchdogRecovery(t *testing.T) {
	exe, _ := filepath.Abs("../core/3proxy.exe")
	m := New(exe, t.TempDir())
	t.Cleanup(m.Close)
	m.config.HTTP = freePort(t)
	m.config.SOCKS = 0
	if err := m.Start(); err != nil {
		t.Fatal(err)
	}
	old := m.current
	if err := old.cmd.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	<-old.done
	now := time.Now()
	if state, n := Monitor(m, now); state != "retry" || n == "" {
		t.Fatal(state, n)
	}
	if state, _ := Monitor(m, now.Add(4*time.Second)); state != "retry" {
		t.Fatal(state)
	}
	if state, _ := Monitor(m, now.Add(5*time.Second)); state != "running" || old == m.current {
		t.Fatal(state)
	}
	if err := m.Stop(); err != nil {
		t.Fatal(err)
	}
	if state, n := Monitor(m, time.Now()); state != "stopped" || n != "" {
		t.Fatal(state, n)
	}
}

func TestWatchdogLimits(t *testing.T) {
	m := New("missing.exe", t.TempDir())
	defer m.Close()
	m.config.HTTP = freePort(t)
	m.config.SOCKS = 0
	m.watch.armed = true
	now := time.Now()
	Monitor(m, now)
	for i, d := range []time.Duration{5, 15, 30} {
		if delay := m.watch.next.Sub(now); delay < d*time.Second || delay > (d+5)*time.Second {
			t.Fatal(delay)
		}
		now = m.watch.next
		state, n := Monitor(m, now)
		if i == 2 && (state != "error" || n == "") {
			t.Fatal(state, n)
		}
	}
	if state, n := Monitor(m, now.Add(time.Hour)); state != "error" || n != "" {
		t.Fatal(state, n)
	}
	if err := m.Stop(); err != nil {
		t.Fatal(err)
	}
	m.config.Notifications = false
	m.watch.armed = true
	if state, n := Monitor(m, now); state != "retry" || n != "" {
		t.Fatal(state, n)
	}
	m.Stop()
	if state, _ := Monitor(m, now.Add(time.Minute)); state != "stopped" {
		t.Fatal(state)
	}
	m.config.Watchdog = false
	m.watch.armed = true
	if state, _ := Monitor(m, now); state == "retry" {
		t.Fatal(state)
	}
	w := recovery{attempts: []time.Time{now.Add(-5 * time.Minute)}}
	w.schedule(now)
	if w.next.Sub(now) != 5*time.Second {
		t.Fatal(w)
	}
}
