package engine

import "time"

const limitMessage = "Автозапуск остановлен после трёх попыток за 5 минут. Проверьте конфигурацию и запустите прокси вручную."

type recovery struct {
	armed, exhausted, reported bool
	next                       time.Time
	attempts                   []time.Time
}

func (m *Manager) live() bool {
	if m.current == nil {
		return false
	}
	select {
	case <-m.current.done:
		return false
	default:
		return true
	}
}

// Monitor runs independently of the WebView, including while hidden.
// All transitions share the same lock as Stop, Save and Close.
func Monitor(m *Manager, now time.Time) (state, notice string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return "stopped", ""
	}
	if m.live() {
		s := m.current
		s.mu.Lock()
		last := s.last
		s.mu.Unlock()
		if time.Since(last) > 4*time.Second {
			return "lost", ""
		}
		return "running", ""
	}
	w := &m.watch
	if w.armed {
		w.armed = false
		notice = "Ядро 3proxy неожиданно завершило работу."
		if m.config.Watchdog {
			w.schedule(now)
		}
	} else if !w.next.IsZero() && !now.Before(w.next) {
		w.next = time.Time{}
		w.attempts = append(w.attempts, now)
		// A failed readiness check may call stop and clear the watch.
		attempts := w.attempts
		started := time.Now()
		if err := m.start(m.config); err == nil {
			return "running", ""
		}
		w.attempts = attempts
		w.schedule(now.Add(time.Since(started)))
	}
	if w.exhausted && !w.reported {
		notice = limitMessage
		w.reported = true
	}
	if !m.config.Notifications {
		notice = ""
	}
	if !w.next.IsZero() {
		return "retry", notice
	}
	if w.exhausted || m.configErr != nil || (m.current != nil && !m.stopped) {
		return "error", notice
	}
	return "stopped", notice
}

func (w *recovery) schedule(now time.Time) {
	for len(w.attempts) > 0 && now.Sub(w.attempts[0]) >= 5*time.Minute {
		w.attempts = w.attempts[1:]
	}
	delays := [...]time.Duration{5, 15, 30}
	if len(w.attempts) >= len(delays) {
		w.exhausted = true
		return
	}
	w.next = now.Add(delays[len(w.attempts)] * time.Second)
}
