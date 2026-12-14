import './settings'
type Config = {
  Bind: string
  Allowed: string
  HTTP: number
  SOCKS: number
  AutoStart: boolean
  StartHidden: boolean
  CloseToTray: boolean
  Watchdog: boolean
  Notifications: boolean
  User: string
  DownloadKbps: number
  UploadKbps: number
  ParentAddr: string
  ParentType: string
}
type Sample = { RX: number; TX: number }
type Totals = { RX: number; TX: number; Since: number }
type Stat = { Label: string; RX: number; TX: number }
type Stats = { Total: Totals; Days: Stat[] | null; Months: Stat[] | null }
type View = {
  State: string
  Detail: string
  Config: Config
  Uptime: number
  Today: number
  RetryIn: number
  SampleTime: number
  RX: number
  TX: number
  Totals: Totals
  Clients: { Address: string; Port: number; Protocol: string }[] | null
  History: Sample[] | null
  Logs: string[] | null
}
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T
const runtimePath = '/wails/runtime.js'
const runtime = import(/* @vite-ignore */ runtimePath)
async function call(method: string, ...args: unknown[]) {
  return (await runtime).Call.ByName(
    'github.com/ashtray01/ashproxy/desktop/engine.Manager.' + method,
    ...args,
  )
}
const states: Record<string, string> = {
  running: 'Работает',
  stopped: 'Остановлен',
  error: 'Ошибка',
  lost: 'Нет связи с ядром',
}
let view: View | undefined,
  busy = false,
  polling = false,
  initialized = false,
  revision = 0
function message(value: unknown) {
  el('error').textContent = String(value || '')
  el('error').hidden = !value
}
function size(n: number) {
  const units = ['Б', 'КиБ', 'МиБ', 'ГиБ', 'ТиБ']
  let i = 0
  while (n >= 1024 && i < 4) {
    n /= 1024
    i++
  }
  return (
    n.toLocaleString('ru', { maximumFractionDigits: i ? 1 : 0 }) +
    ' ' +
    units[i]
  )
}
const period = el<HTMLSelectElement>('period')
let historic: Sample[] = [],
  fetched = 0,
  statsFetched = 0
async function refreshHistory() {
  const selected = Number(period.value)
  if (!selected) return
  try {
    const values = await call('Traffic', selected)
    if (Number(period.value) === selected) {
      historic = values
      fetched = Date.now()
      chart(historic)
    }
  } catch (e) {
    message(e)
  }
}
period.onchange = () => {
  fetched = 0
  historic = []
  if (Number(period.value)) void refreshHistory()
  else chart(view?.History || [])
}
let pointerX: number | undefined
const tip = el('point')
el('chart').onmouseleave = () => {
  pointerX = undefined
  tip.hidden = true
}
function chart(points: Sample[]) {
  const minutes = Number(period.value)
  if (!minutes) points = points.slice(-60)
  if (minutes === 5 || minutes === 60) {
    const recent = view?.History || []
    const end = Math.floor(Date.now() / 1000)
    const seconds = minutes * 60
    const step = minutes === 5 ? 1 : 10
    const firstMinute = Math.floor(end / 60) - minutes + 1
    const averages = points
    points = Array.from({ length: seconds / step }, (_, i) => {
      let RX = 0, TX = 0, count = 0
      for (let j = 0; j < step; j++) {
        const offset = 1 - seconds + i * step + j
        const sample = recent[recent.length - 1 + offset] ??
          averages[Math.floor((end + offset) / 60) - firstMinute]
        if (sample) {
          RX += sample.RX
          TX += sample.TX
          count++
        }
      }
      return count ? { RX: RX / count, TX: TX / count } : { RX: 0, TX: 0 }
    })
  }
  const seriesSize = Number(period.value) ? Math.max(2, points.length) : 60
  const canvas = el<HTMLCanvasElement>('chart'),
    dpr = devicePixelRatio || 1
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  canvas.width = w * dpr
  canvas.height = h * dpr
  const g = canvas.getContext('2d')!
  g.scale(dpr, dpr)
  const peak = Math.max(1, ...points.map((p) => Math.max(p.RX, p.TX)))
  g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue(
    'color',
  )
  g.font = '10px system-ui'
  g.fillStyle = g.strokeStyle
  const left = Math.ceil(g.measureText(size(peak) + '/с').width) + 8
  for (let i = 0; i <= 4; i++) {
    g.fillText(size(peak * (4 - i) / 4) + '/с', 2, 10 + (h - 13) * i / 4)
  }
  g.globalAlpha = 0.14
  for (let i = 1; i <= 3; i++) {
    g.beginPath()
    g.moveTo(left, (h * i) / 4)
    g.lineTo(w, (h * i) / 4)
    g.stroke()
  }
  g.globalAlpha = 1
  for (const [key, color] of [
    ['RX', '#428ae1'],
    ['TX', '#39aa81'],
  ] as const) {
    g.strokeStyle = color
    g.lineWidth = 1.8
    g.beginPath()
    points.forEach((p, i) => {
      const x = left + ((w - left) * (seriesSize - points.length + i)) / (seriesSize - 1),
        y = h - 2 - ((h - 5) * p[key]) / peak
      if (i) g.lineTo(x, y)
      else g.moveTo(x, y)
    })
    g.stroke()
  }
  const hover = (x: number) => {
    const i = Math.round(((x - left) / (w - left)) * (seriesSize - 1)) -
      (seriesSize - points.length)
    const p = points[i]
    tip.hidden = !p || x < left
    if (tip.hidden) return
    const step = minutes > 60 ? Math.ceil(minutes / 720) * 60 : minutes === 60 ? 10 : 1
    const end = minutes > 60 ? Math.floor(fetched / 60000) * 60 + 60 :
      Math.floor((minutes ? Date.now() / 1000 : view?.SampleTime || Date.now() / 1000)) + 1
    const t = new Date((end - step * (points.length - i)) * 1000)
    const label = minutes > 60 ? t.toLocaleString('ru', {day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'}) : t.toLocaleTimeString('ru')
    tip.textContent = label + '   ↓ ' + size(p.RX) + '/с   ↑ ' + size(p.TX) + '/с'
    tip.style.left = Math.max(0, Math.min(x - tip.offsetWidth / 2, w - tip.offsetWidth)) + 'px'
  }
  canvas.onmousemove = (e) => hover(pointerX = e.offsetX)
  if (pointerX !== undefined) hover(pointerX)
}
function rows() {
  const body = el('rows')
  body.replaceChildren()
  const q = el<HTMLInputElement>('search').value.trim().toLowerCase()
  const protocol = el<HTMLSelectElement>('protocol').value
  for (const c of view?.Clients || []) {
    if (protocol && c.Protocol !== protocol) continue
    if (!(c.Address + ' ' + c.Port + ' ' + c.Protocol).toLowerCase().includes(q)) continue
    const tr = document.createElement('tr')
    for (const value of [c.Address, c.Port, c.Protocol]) {
      const td = document.createElement('td')
      td.textContent = String(value)
      tr.append(td)
    }
    body.append(tr)
  }
  el('matches').textContent = body.childElementCount + ' из ' + (view?.Clients?.length || 0)
  el('empty').hidden = !!body.childElementCount
  el('empty').textContent = q || protocol ? 'Совпадений нет' : 'Активных соединений нет'
}
const form = el<HTMLFormElement>('configform')
const input = (name: string) =>
  form.elements.namedItem(name) as HTMLInputElement
const anyAddress = /^(0\.0\.0\.0\/0|0\/0)$/
function checkAllowed() {
  const open = input('Allowed')
    .value.split(/[\s,;]+/)
    .some((value) => anyAddress.test(value))
  const warn = el('aclwarn')
  warn.hidden = !open
  warn.textContent = open
    ? 'Внимание: 0.0.0.0/0 разрешает подключения с любого адреса. Если адрес прослушивания не 127.0.0.1, прокси станет доступен всей локальной сети — включите пароль в разделе «Аутентификация».'
    : ''
}
function statsVisible() {
  return !el('stats').hidden
}
function statsTable(id: string, emptyId: string, list: Stat[]) {
  const body = el(id)
  body.replaceChildren()
  for (const s of list) {
    const tr = document.createElement('tr')
    for (const value of [s.Label, size(s.RX), size(s.TX), size(s.RX + s.TX)]) {
      const td = document.createElement('td')
      td.textContent = value
      tr.append(td)
    }
    body.append(tr)
  }
  el(emptyId).hidden = !!list.length
}
function drawStats(s: Stats) {
  el('statrx').textContent = size(s.Total.RX)
  el('stattx').textContent = size(s.Total.TX)
  el('statsum').textContent = size(s.Total.RX + s.Total.TX)
  el('statsince').textContent = s.Total.Since
    ? 'Учёт с ' +
      new Date(s.Total.Since * 1000).toLocaleString('ru', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : 'Учёт ещё не вёлся'
  const days = s.Days || [],
    months = s.Months || []
  statsTable('dayrows', 'daysempty', days)
  statsTable('monthrows', 'monthsempty', months)
  el<HTMLButtonElement>('resetstats').disabled = busy || !(days.length || s.Total.RX)
}
async function refreshStats() {
  try {
    const s: Stats = await call('Stats')
    statsFetched = Date.now()
    drawStats(s)
  } catch (e) {
    message(e)
  }
}
function formatUptime(seconds: number) {
  const days = Math.floor(seconds / 86400)
  const time = new Date((seconds % 86400) * 1000).toISOString().slice(11, 19)
  return days ? days + ' д ' + time : time
}

function endpoint(id: string, protocol: string, host: string, port: number) {
  const button = el<HTMLButtonElement>(id)
  const address = host + ':' + port
  button.hidden = !port
  if (button.dataset.address === address) return
  button.dataset.address = address
  const label = protocol + ' ' + address
  button.textContent = label
  button.title = 'Скопировать ' + address
  button.onclick = async () => {
    try {
      await (await runtime).Clipboard.SetText(address)
      button.textContent = '✓ Скопировано'
    } catch {
      message('Не удалось скопировать ' + address)
    }
    setTimeout(() => {
      if (button.dataset.address === address) button.textContent = label
    }, 1400)
  }
}
function draw(v: View) {
  if (view?.Detail && !v.Detail && el('error').textContent === view.Detail) message('')
  view = v
  const c = v.Config,
    active = ['running', 'lost'].includes(v.State)
  el('state').dataset.state = v.State
  el('state').textContent = v.State === 'retry' ? 'Перезапуск через ' + v.RetryIn + ' с' : states[v.State] || v.State
  el<HTMLButtonElement>('start').disabled = busy || active
  el<HTMLButtonElement>('stop').disabled = busy || (!active && v.State !== 'retry')
  el<HTMLButtonElement>('restart').disabled = busy || !active
  el('uptime').textContent = active
    ? formatUptime(v.Uptime)
    : '—'
  endpoint('httpCopy', 'HTTP', c.Bind, c.HTTP)
  endpoint('socksCopy', 'SOCKS5', c.Bind, c.SOCKS)
  el('today').textContent = size(v.Today)
  el('sessionSum').textContent = size(v.RX + v.TX)
  el('rx').textContent = size(v.RX)
  el('tx').textContent = size(v.TX)
  const total = v.Totals || { RX: 0, TX: 0, Since: 0 }
  el('total').textContent = size(total.RX + total.TX)
  el('total').title =
    'Принято ' + size(total.RX) + ', передано ' + size(total.TX)
  el('count').textContent = String(
    new Set((v.Clients || []).map((it) => it.Address)).size,
  )
  el('sessions').textContent = 'Соединений: ' + (v.Clients?.length || 0)
  const points = v.History || [],
    p = active ? points.at(-1) : undefined
  el('rate').textContent =
    '↓ ' + size(p?.RX || 0) + '/с   ↑ ' + size(p?.TX || 0) + '/с'
  chart(Number(period.value) ? historic : points)
  rows()
  if (Number(period.value) && Date.now() - fetched > 5000) {
    fetched = Date.now()
    void refreshHistory()
  }
  el('logs').textContent =
    (v.Logs || []).slice().reverse().join('\n') || 'Записей пока нет'
  if (v.Detail) message(v.Detail)
  el('account').textContent = c.User
    ? 'Требуется пароль · ' + c.User
    : 'Доступ по разрешённой подсети'
  el<HTMLButtonElement>('removeuser').disabled = !c.User || busy
  if (statsVisible() && Date.now() - statsFetched > 10000) {
    statsFetched = Date.now()
    void refreshStats()
  }
  if (!initialized) {
    for (const key of [
      'Bind',
      'Allowed',
      'HTTP',
      'SOCKS',
      'DownloadKbps',
      'UploadKbps',
      'ParentAddr',
    ] as const)
      input(key).value = String(c[key])
    el<HTMLSelectElement>('parenttype').value = c.ParentType
    initialized = true
  }
  checkAllowed()
  for (const [id, key] of [
    ['auto', 'AutoStart'],
    ['hidden', 'StartHidden'],
    ['closeToTray', 'CloseToTray'],
    ['watchdog', 'Watchdog'],
    ['notifications', 'Notifications'],
  ] as const) {
    el<HTMLInputElement>(id).checked = c[key]
    el<HTMLInputElement>(id).disabled = busy
  }
}
async function poll() {
  if (polling || busy) return
  polling = true
  const rev = revision
  try {
    const v = await call('Status')
    if (!busy && rev === revision) draw(v)
  } catch (e) {
    message(e)
  } finally {
    polling = false
  }
}
async function action(
  method: string,
  args: unknown[] = [],
  feedback = '',
): Promise<boolean> {
  if (busy) return false
  let ok = false
  busy = true
  revision++
  message('')
  el('saved').textContent = ''
  if (view) draw(view)
  el('state').textContent = (
    {
      Start: 'Запускается…',
      Stop: 'Останавливается…',
      Restart: 'Перезапускается…',
      Save: 'Применяется…',
      Restore: 'Восстанавливается…',
      ResetTraffic: 'Обнуляется…',
      SetCredential: 'Применяется…',
    } as Record<string, string>
  )[method]
  try {
    await call(method, ...args)
    ok = true
    el('saved').textContent = feedback
  } catch (e) {
    message(e)
  } finally {
    busy = false
    try {
      draw(await call('Status'))
    } catch (e) {
      message(e)
    }
  }
  return ok
}
for (const [id, method] of [
  ['start', 'Start'],
  ['stop', 'Stop'],
  ['restart', 'Restart'],
])
  el(id).onclick = () => void action(method)
form.onsubmit = async (e) => {
  e.preventDefault()
  if (!view) return
  const saved = await action(
    'Save',
    [
      {
        ...view.Config,
        Bind: input('Bind').value.trim(),
        Allowed: input('Allowed').value.trim(),
        HTTP: Number(input('HTTP').value),
        SOCKS: Number(input('SOCKS').value),
        DownloadKbps: Number(input('DownloadKbps').value),
        UploadKbps: Number(input('UploadKbps').value),
        ParentAddr: input('ParentAddr').value.trim(),
        ParentType: el<HTMLSelectElement>('parenttype').value,
      },
    ],
    'Сохранено',
  )
  if (saved && view) {
    // Show the subnets as the engine stored them.
    initialized = false
    draw(view)
  }
}
for (const [id, key] of [
  ['auto', 'AutoStart'],
  ['hidden', 'StartHidden'],
  ['closeToTray', 'CloseToTray'],
  ['watchdog', 'Watchdog'],
  ['notifications', 'Notifications'],
])
  el<HTMLInputElement>(id).onchange = (e) => {
    if (view)
      void action('Save', [
        { ...view.Config, [key]: (e.target as HTMLInputElement).checked },
      ])
  }
el<HTMLFormElement>('credentials').onsubmit = (e) => {
  e.preventDefault()
  const password = el<HTMLInputElement>('password')
  void action('SetCredential', [
    el<HTMLInputElement>('username').value,
    password.value,
  ])
  password.value = ''
}
el('removeuser').onclick = () => void action('SetCredential', ['', ''])
async function versions() {
  try {
    const values: string[] = await call('Backups'),
      select = el<HTMLSelectElement>('versions')
    select.replaceChildren(
      ...values.map(
        (name) =>
          new Option(name.slice(0, 8) + ' ' + name.slice(9, 15) + ' UTC', name),
      ),
    )
    if (!values.length) select.add(new Option('Копий пока нет', ''))
    el<HTMLButtonElement>('restore').disabled = !values.length
  } catch (e) {
    message(e)
  }
}
el<HTMLDetailsElement>('backups').ontoggle = (e) => {
  if ((e.target as HTMLDetailsElement).open) void versions()
}
el('restore').onclick = async () => {
  initialized = false
  await action(
    'Restore',
    [el<HTMLSelectElement>('versions').value],
    'Восстановлено',
  )
  await versions()
  if (view) {
    initialized = false
    draw(view)
  }
}
el('search').oninput = rows
el('protocol').onchange = rows
input('Allowed').oninput = checkAllowed
el('resetstats').onclick = async () => {
  if (
    !confirm(
      'Обнулить сохранённую статистику трафика? Отменить это действие нельзя.',
    )
  )
    return
  if (await action('ResetTraffic', [], 'Статистика обнулена'))
    await refreshStats()
}
for (const b of document.querySelectorAll<HTMLButtonElement>('nav button'))
  b.onclick = () => {
    for (const s of document.querySelectorAll('main section'))
      (s as HTMLElement).hidden = s.id !== b.dataset.tab
    for (const n of document.querySelectorAll('nav button'))
      n.removeAttribute('aria-current')
    b.setAttribute('aria-current', 'page')
    if (view) chart(Number(period.value) ? historic : view.History || [])
    if (b.dataset.tab === 'stats') void refreshStats()
  }
const theme = el<HTMLSelectElement>('theme')
theme.value = localStorage.getItem('theme') || 'system'
function applyTheme() {
  document.documentElement.style.colorScheme =
    theme.value === 'system' ? 'light dark' : theme.value
}
theme.onchange = () => {
  localStorage.setItem('theme', theme.value)
  applyTheme()
}
applyTheme()
document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll() })
new ResizeObserver(() => {
  if (view) chart(Number(period.value) ? historic : view.History || [])
}).observe(el('chart'))
void poll()
setInterval(() => {
  if (!document.hidden) void poll()
}, 1000)
