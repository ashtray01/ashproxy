package main

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/ashtray01/ashproxy/desktop/engine"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

var stateLabels = map[string]string{"running": "Работает", "lost": "Нет связи с ядром", "retry": "Ожидание перезапуска", "error": "Ошибка", "stopped": "Остановлен"}

//go:embed assets/app.png
var logo []byte

func statusIcon(state string) []byte {
	src, err := png.Decode(bytes.NewReader(logo))
	if err != nil {
		return appIcon
	}
	dot := color.RGBA{150, 160, 175, 255}
	switch state {
	case "running":
		dot = color.RGBA{36, 212, 134, 255}
	case "lost", "retry":
		dot = color.RGBA{255, 182, 46, 255}
	case "error":
		dot = color.RGBA{255, 72, 83, 255}
	}
	dst := image.NewRGBA(image.Rect(0, 0, 32, 32))
	for y := 0; y < 32; y++ {
		for x := 0; x < 32; x++ {
			d := (x-23)*(x-23) + (y-23)*(y-23)
			switch {
			case d <= 49:
				dst.SetRGBA(x, y, dot)
			case d <= 64:
				dst.SetRGBA(x, y, color.RGBA{20, 26, 34, 255})
			default:
				dst.Set(x, y, src.At(x*src.Bounds().Dx()/32, y*src.Bounds().Dy()/32))
			}
		}
	}
	var data bytes.Buffer
	if png.Encode(&data, dst) != nil {
		return appIcon
	}
	return data.Bytes()
}

// A Windows notification registration failure must not block proxy startup.
type desktopNotifications struct {
	service *notifications.NotificationService
}

func (n *desktopNotifications) ServiceStartup(ctx context.Context, options application.ServiceOptions) error {
	s := notifications.New()
	if err := s.ServiceStartup(ctx, options); err != nil {
		log.Print(err)
		return nil
	}
	n.service = s
	return nil
}

func (n *desktopNotifications) ServiceShutdown() error {
	if n.service != nil {
		return n.service.ServiceShutdown()
	}
	return nil
}

func supervise(ctx context.Context, m *engine.Manager, n *desktopNotifications, update func(string)) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	previous := ""
	for ctx.Err() == nil {
		state, notice := engine.Monitor(m, time.Now())
		if ctx.Err() != nil {
			return
		}
		if previous != state {
			update(state)
			previous = state
		}
		if notice != "" && n.service != nil {
			if err := n.service.SendNotification(notifications.NotificationOptions{ID: "core-" + state, Title: "AshProxy", Body: notice}); err != nil {
				log.Print(err)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

type windowPlacement struct {
	path   string
	mu     sync.Mutex
	bounds application.Rect
}

func (p *windowPlacement) restore(app *application.App, w *application.WebviewWindow) {
	data, err := os.ReadFile(p.path)
	var r application.Rect
	if err == nil && json.Unmarshal(data, &r) == nil && r.Width >= 400 && r.Height >= 300 {
		for _, screen := range app.Screen.GetAll() {
			a := screen.WorkArea
			if r.X >= a.X && r.X < a.X+a.Width && r.Y >= a.Y && r.Y < a.Y+a.Height {
				r.Width = min(r.Width, a.Width)
				r.Height = min(r.Height, a.Height)
				r.X = min(r.X, a.X+a.Width-r.Width)
				r.Y = min(r.Y, a.Y+a.Height-r.Height)
				w.SetBounds(r)
				break
			}
		}
	}
	capture := func(*application.WindowEvent) {
		if w.IsMinimised() || w.IsMaximised() || !w.IsVisible() {
			return
		}
		b := w.Bounds()
		if b.Width < 400 || b.Height < 300 {
			return
		}
		p.mu.Lock()
		p.bounds = b
		p.mu.Unlock()
	}
	w.OnWindowEvent(events.Common.WindowDidMove, capture)
	w.OnWindowEvent(events.Common.WindowDidResize, capture)
	capture(nil)
}

func (p *windowPlacement) save() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.bounds.Width == 0 {
		return
	}
	data, err := json.Marshal(p.bounds)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(p.path), 0700)
	}
	if err == nil {
		err = os.WriteFile(p.path, data, 0600)
	}
	if err != nil {
		log.Print(err)
	}
}
