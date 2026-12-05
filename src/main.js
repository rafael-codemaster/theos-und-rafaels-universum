import '@fontsource/cormorant-garamond/300.css'
import '@fontsource/cormorant-garamond/400.css'
import '@fontsource/cormorant-garamond/500.css'
import '@fontsource/cormorant-garamond/300-italic.css'
import '@fontsource/cormorant-garamond/400-italic.css'
import './style.css'
import memories from '../stars.json'
import trips from '../trips.json'
import { buildUniverse } from './layout.js'
import { createSky } from './sky.js'
import { moonPhase, zodiacFor } from './celestial.js'

const $ = (selector) => document.querySelector(selector)
const els = {
  universe: $('.universe'),
  canvas: $('.sky'),
  title: $('.title'),
  heading: $('.title h1'),
  subtitle: $('.subtitle'),
  switch: $('.world-switch'),
  labels: $('.labels'),
  closing: $('.closing'),
  moonCaption: $('.moon-caption'),
  home: $('.home'),
  memory: $('.memory'),
  scroll: $('.memory-scroll'),
  close: $('.memory-close'),
  back: $('.memory-return'),
  date: $('.memory-date'),
  memoryTitle: $('.memory-title'),
  photos: $('.memory-photos'),
  text: $('.memory-text'),
  lightbox: $('.lightbox'),
  lightboxImg: $('.lightbox-img'),
  lightboxCount: $('.lightbox-count'),
  probe: $('.safe-probe'),
}

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
const coarsePointer = window.matchMedia('(pointer: coarse)').matches
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
const lerp = (a, b, t) => a + (b - a) * t
const easeOut = (t) => 1 - Math.pow(1 - t, 3)
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

/* ---------- Memories from stars.json and trips.json ---------- */

function readMemories(list, file, { dateLabels = false } = {}) {
  if (!Array.isArray(list)) {
    console.warn(`${file} should contain a list: [ { ... }, { ... } ]`)
    return []
  }
  const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
  return list
    .filter((m) => m && typeof m === 'object' && text(m.title))
    .map((m) => {
      const date = text(m.date)
      return {
        title: text(m.title),
        label: dateLabels && date ? date : text(m.title),
        text: text(m.text),
        photos: [m.image, ...(Array.isArray(m.photos) ? m.photos : [])].map(text).filter(Boolean),
        date,
      }
    })
}

/** Two skies: our memories, and the trips we took together. */
const WORLDS = {
  main: {
    name: 'main',
    entries: readMemories(memories, 'stars.json'),
    title: 'Theos und Rafaels Universum',
    subtitle: 'Jeder Stern trägt ein Stück von uns.',
    closing: 'Unser Universum wächst noch immer, und ich hoffe, es hört nie damit auf.',
    switchTo: 'trips',
    switchLabel: 'Unsere Erlebnisse',
    back: 'Zurück zu unserem Universum',
    group: 'Unsere Erinnerungen',
    hash: '',
    starHash: 'star',
    seenKey: 'our-little-universe:stars-seen',
    offset: { x: 0, y: 0 },
    zodiac: true,
  },
  trips: {
    name: 'trips',
    entries: readMemories(trips, 'trips.json', { dateLabels: true }),
    dateLabels: true,
    timeline: true,
    title: 'Theos und Rafaels Universum',
    subtitle: 'Unsere Erlebnisse',
    closing: '',
    switchTo: 'main',
    switchLabel: 'Unser Universum',
    back: 'Zurück zu unseren Erlebnissen',
    group: 'Unsere Reisen',
    hash: '#erlebnisse',
    starHash: 'reise',
    seenKey: 'our-little-universe:trips-seen',
    empty: 'Die Fotos folgen bald.',
    // A different corner of the sky, so the nebulae look different here.
    offset: { x: -3000, y: 2000 },
  },
}

function photoUrl(image) {
  if (/^(https?:)?\/\//.test(image)) return image
  const path = image.replace(/^\/?(public\/)?(photos\/)?/, '')
  return `${import.meta.env.BASE_URL}photos/${path.split('/').map(encodeURIComponent).join('/')}`
}

/* ---------- State ---------- */

const sky = createSky(els.canvas)
const startHash = parseHash()
let world = WORLDS[startHash.world]
let worldPushed = false
let switching = false

const view = {
  W: 0,
  H: 0,
  cam: { x: 0, y: 0, z: 1 },
  home: { x: 0, y: 0, z: 1 },
  homeZ: 1,
  minZ: 0.3,
  maxZ: 3,
  stars: [],
  edges: [],
  waiting: [],
  dust: [],
  bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 },
  zodiac: [],
  moon: null,
  dim: 0,
  focus: 0,
  focusIndex: -1,
  hover: -1,
  warp: 0,
  glare: 1,
  reveal: 0,
  reduce: motionQuery.matches,
}

let portrait = window.innerHeight >= window.innerWidth
let safe = { top: 0, right: 0, bottom: 0, left: 0 }
let titleSize = { w: 300, h: 120 }
let closingSize = { w: 300, h: 44 }
let titleAnchor = { x: 0, y: 0 }
let placedAtZ = 0
let placedAt = { x: 0, y: 0 }
let interacted = false
let flight = null
let velocity = { x: 0, y: 0 }
let lastMoveAt = 0
let openIndex = -1
let memoryShown = false
let memoryShowAt = 0
let closingMemory = false
let savedCam = null
let focusTarget = 0
let dimTarget = 0
let returnFocus = null
let pendingHashStar = startHash.star
let introStart = performance.now() / 1000
let lastFrame = introStart
let lastStarAt = 0

motionQuery.addEventListener('change', (e) => (view.reduce = e.matches))
/* ---------- Building the universe ---------- */

function build() {
  const previous = view.stars
  Object.assign(view, buildUniverse(world.entries, portrait, { timeline: !!world.timeline }))
  const { x: ox, y: oy } = world.offset
  for (const p of [...view.stars, ...view.waiting, ...view.dust]) {
    p.x += ox
    p.y += oy
  }
  const b = view.bounds
  view.bounds = { minX: b.minX + ox, maxX: b.maxX + ox, minY: b.minY + oy, maxY: b.maxY + oy }
  view.zodiac = world.zodiac && view.stars.length ? zodiacFor(view.bounds, portrait) : []
  view.stars.forEach((s, i) => {
    const old = previous[i]
    if (old) Object.assign(s, { el: old.el, at: old.at, newborn: old.newborn, w: old.w, h: old.h })
  })
}

/** A date range may only wrap at its dash: "30. Oktober –" / "3. November 2026". */
function keepDatesTogether(label) {
  return label
    .split(/\s*[–-]\s*/)
    .map((part) => part.replace(/\s+/g, '\u00a0'))
    .join(' – ')
}

function createLabels() {
  els.labels.replaceChildren()
  for (const s of view.stars) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'star-label'
    const span = document.createElement('span')
    span.textContent = world.dateLabels ? keepDatesTogether(s.label) : s.label
    button.classList.toggle('is-date', !!world.dateLabels)
    button.append(span)
    button.addEventListener('click', () => openMemory(s.index))
    button.addEventListener('focus', () => bringIntoView(s))
    s.el = button
    s.transform = ''
    s.visible = false
    els.labels.append(button)
  }
}

/** Stars appear one by one; memories added since the last visit are born last. */
function scheduleIntro() {
  const n = view.stars.length
  let seen = null
  try {
    const stored = window.localStorage.getItem(world.seenKey)
    if (stored !== null) seen = Number(stored)
    window.localStorage.setItem(world.seenKey, String(n))
  } catch {
    /* Private browsing: every star simply appears normally. */
  }
  const known = seen === null || !Number.isFinite(seen) ? n : Math.min(seen, n)
  const step = Math.min(0.26, 2.2 / Math.max(known, 1))
  view.stars.forEach((s, i) => {
    s.newborn = i >= known
    s.at = view.reduce ? 0.2 : s.newborn ? 1.1 + known * step + 0.9 + (i - known) * 0.8 : 1.1 + i * step
    s.appear = 0
    s.line = 0
    s.born = 0
  })
  lastStarAt = view.stars.reduce((m, s) => Math.max(m, s.at), 0.8)
}

function measure() {
  const cs = getComputedStyle(els.probe)
  safe = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  }
  const h1 = els.title.querySelector('h1')
  titleSize = { w: Math.min(view.W, h1.offsetWidth + 24), h: els.title.offsetHeight }
  closingSize = { w: els.closing.offsetWidth, h: els.closing.offsetHeight }
  for (const s of view.stars) {
    s.w = s.el.offsetWidth
    s.h = s.el.offsetHeight
  }
}

/** The resting view: every memory in sight, below the title. */
function computeHome() {
  const { W, H, bounds: b } = view
  const short = H < 500
  const top = safe.top + 18 + titleSize.h + (short ? 40 : 58)
  const bottom = safe.bottom + (short ? 84 : 120)
  const side = 18 + 40
  const availW = Math.max(80, W - safe.left - safe.right - side * 2)
  const availH = Math.max(80, H - top - bottom)
  const bw = b.maxX - b.minX
  const bh = b.maxY - b.minY
  const fit = Math.min(bw ? availW / bw : Infinity, bh ? availH / bh : Infinity)
  const z = clamp(fit, 0.45, 1.25)
  const centerX = safe.left + (W - safe.left - safe.right) / 2
  const centerY = top + availH / 2
  const home = {
    x: (b.minX + b.maxX) / 2 - (centerX - W / 2) / z,
    y: (b.minY + b.maxY) / 2 - (centerY - H / 2) / z,
    z,
  }
  view.home = home
  view.homeZ = z
  view.minZ = Math.max(0.16, Math.min(z * 0.6, fit * 0.85))
  view.maxZ = Math.max(3, z * 3.2)
  titleAnchor = { x: home.x, y: home.y + (safe.top + 18 + titleSize.h - H / 2) / z }
  placeMoon(top, bottom)
}

const moonSky = moonPhase()

/** The real moon sits in whichever corner of the sky is emptiest. */
function placeMoon(top, bottom) {
  const { W, H, home } = view
  const z = home.z
  const left = safe.left + 42
  const right = W - safe.right - 42
  const titleBottom = safe.top + 18 + titleSize.h
  const title = [(W - titleSize.w) / 2 - 30, 0, (W + titleSize.w) / 2 + 30, titleBottom + 10]
  const candidates = [
    [right, safe.top + 52],
    [left, safe.top + 52],
    [right, top + 20],
    [left, top + 20],
    [right, H - bottom - 20],
    [left, H - bottom - 20],
  ].filter(([x, y]) => !(x > title[0] && x < title[2] && y > title[1] && y < title[3]))
  const points = view.stars.map((s) => [(s.x - home.x) * z + W / 2, (s.y - home.y) * z + H / 2])
  let best = candidates[0]
  let bestScore = -Infinity
  for (const c of candidates) {
    const score = Math.min(...points.map(([x, y]) => Math.hypot(x - c[0], y - c[1])), 400)
    if (score > bestScore + 20) {
      best = c
      bestScore = score
    }
  }
  view.moon = { x: home.x + (best[0] - W / 2) / z, y: home.y + (best[1] - H / 2) / z, sky: moonSky }
}

function moonOnScreen() {
  if (!view.moon) return null
  const r = 15 * clamp(Math.sqrt(view.cam.z / view.homeZ), 0.75, 1.6)
  return { x: toScreenX(view.moon.x), y: toScreenY(view.moon.y), r }
}

let moonCaptionUntil = 0

function showMoonCaption() {
  els.moonCaption.replaceChildren(
    Object.assign(document.createElement('span'), { textContent: moonSky.name }),
    Object.assign(document.createElement('span'), { textContent: 'Derselbe Mond über uns beiden.' }),
  )
  moonCaptionUntil = performance.now() + 4500
}

function resize() {
  const W = window.innerWidth
  const H = window.innerHeight
  view.W = W
  view.H = H
  sky.resize(W, H)

  const nowPortrait = H >= W
  const turned = nowPortrait !== portrait
  if (turned) {
    portrait = nowPortrait
    build()
  }
  measure()
  computeHome()
  if (openIndex !== -1) {
    flight = null
    view.cam = memoryCamera(view.stars[openIndex])
    savedCam = { ...view.home }
  } else if (!interacted || turned) {
    flight = null
    view.cam = { ...view.home }
  }
  clampCamera()
  placeLabels()
}

/* ---------- Camera ---------- */

const toScreenX = (x) => (x - view.cam.x) * view.cam.z + view.W / 2
const toScreenY = (y) => (y - view.cam.y) * view.cam.z + view.H / 2

function clampCamera() {
  const { cam, bounds: b, W, H } = view
  cam.z = clamp(cam.z, view.minZ, view.maxZ)
  const mx = 220 + (W * 0.3) / cam.z
  const my = 220 + (H * 0.3) / cam.z
  cam.x = clamp(cam.x, b.minX - mx, b.maxX + mx)
  cam.y = clamp(cam.y, b.minY - my, b.maxY + my)
}

function pan(dx, dy) {
  view.cam.x -= dx / view.cam.z
  view.cam.y -= dy / view.cam.z
  clampCamera()
}

function zoomAt(px, py, factor) {
  const { cam, W, H } = view
  const wx = cam.x + (px - W / 2) / cam.z
  const wy = cam.y + (py - H / 2) / cam.z
  cam.z = clamp(cam.z * factor, view.minZ, view.maxZ)
  cam.x = wx - (px - W / 2) / cam.z
  cam.y = wy - (py - H / 2) / cam.z
  clampCamera()
}

function fly(to, duration, onDone, delay = 0) {
  flight = {
    from: { ...view.cam },
    to: { ...to },
    start: performance.now() / 1000 + delay,
    duration,
    onDone,
  }
}

function updateFlight(now) {
  if (!flight) return
  const p = clamp((now - flight.start) / flight.duration, 0, 1)
  const e = easeInOut(p)
  const { from, to } = flight
  view.cam.z = Math.exp(lerp(Math.log(from.z), Math.log(to.z), e))
  view.cam.x = lerp(from.x, to.x, e)
  view.cam.y = lerp(from.y, to.y, e)
  if (p >= 1) {
    const done = flight.onDone
    flight = null
    done?.()
  }
}

function stopMotion() {
  velocity = { x: 0, y: 0 }
  if (flight && openIndex === -1) flight = null
}

function goHome() {
  interacted = true
  stopMotion()
  if (view.reduce) view.cam = { ...view.home }
  else fly(view.home, 1.4)
}

function bringIntoView(s) {
  if (openIndex !== -1) return
  const x = toScreenX(s.x)
  const y = toScreenY(s.y)
  const m = 90
  if (x > m && x < view.W - m && y > m && y < view.H - m) return
  stopMotion()
  const to = { x: s.x, y: s.y, z: Math.max(view.cam.z, view.homeZ) }
  if (view.reduce) view.cam = to
  else fly(to, 0.9)
}

/* ---------- Labels: never overlapping ---------- */

function placeLabels() {
  const { cam, stars, bounds: b, W } = view
  const z = cam.z
  placedAtZ = z
  placedAt = { x: cam.x, y: cam.y }
  const centerX = W / 2
  const scale = clamp(Math.sqrt(z / view.homeZ), 0.75, 1.9)
  const gap = 12 + 7 * scale
  const rel = (x, y) => [(x - cam.x) * z, (y - cam.y) * z]

  const [tx, ty] = rel(titleAnchor.x, titleAnchor.y)
  const [cx, cy] = rel((b.minX + b.maxX) / 2, b.maxY)
  const obstacles = [
    [tx - titleSize.w / 2, ty - titleSize.h, tx + titleSize.w / 2, ty],
    [cx - closingSize.w / 2, cy + 62, cx + closingSize.w / 2, cy + 62 + closingSize.h],
  ]
  if (view.moon) {
    const [mx, my] = rel(view.moon.x, view.moon.y)
    const mr = 15 * clamp(Math.sqrt(z / view.homeZ), 0.75, 1.6) + 8
    obstacles.push([mx - mr, my - mr, mx + mr, my + mr])
  }
  const points = stars.map((s) => rel(s.x, s.y))
  const dots = points.map(([x, y]) => [x - 9, y - 9, x + 9, y + 9])

  const candidatesFor = (s) => {
    const { w, h } = s
    return [
      { dx: -w / 2, dy: gap, align: 'center' },
      { dx: -w / 2, dy: -gap - h, align: 'center' },
      { dx: gap + 2, dy: -h / 2, align: 'left' },
      { dx: -gap - 2 - w, dy: -h / 2, align: 'right' },
      { dx: -w * 0.18, dy: gap - 2, align: 'left' },
      { dx: -w * 0.82, dy: gap - 2, align: 'right' },
      { dx: -w * 0.18, dy: -gap + 2 - h, align: 'left' },
      { dx: -w * 0.82, dy: -gap + 2 - h, align: 'right' },
    ]
  }

  const arrange = (order) => {
    const placed = []
    const result = new Array(stars.length).fill(null)
    for (const i of order) {
      const s = stars[i]
      const [x, y] = points[i]
      for (const c of candidatesFor(s)) {
        const r = [x + c.dx - 5, y + c.dy - 3, x + c.dx + s.w + 5, y + c.dy + s.h + 3]
        if (r[0] + centerX < 2 || r[2] + centerX > W - 2) continue
        if (placed.some((o) => overlaps(o, r))) continue
        if (obstacles.some((o) => overlaps(o, r))) continue
        if (dots.some((d) => overlaps(d, r))) continue
        result[i] = c
        placed.push(r)
        break
      }
    }
    return result
  }

  // Older memories get first choice; a few other orders are tried in case
  // they let more labels fit.
  const byIndex = stars.map((_, i) => i)
  const orders = [byIndex]
  if (stars.length <= 60) {
    orders.push(
      [...byIndex].reverse(),
      [...byIndex].sort((a, b) => points[a][1] - points[b][1]),
      [...byIndex].sort((a, b) => points[b][1] - points[a][1]),
      [...byIndex].sort((a, b) => points[a][0] - points[b][0]),
    )
  }
  let best = null
  let bestCount = -1
  for (const order of orders) {
    const result = arrange(order)
    const count = result.filter(Boolean).length
    if (count > bestCount) {
      best = result
      bestCount = count
    }
  }

  stars.forEach((s, i) => {
    s.place = best[i]
    if (s.place && s.el.dataset.align !== s.place.align) s.el.dataset.align = s.place.align
  })
}

function hitTest(px, py) {
  const radius = coarsePointer ? 32 : 22
  let best = -1
  let bestScore = Infinity
  for (const s of view.stars) {
    if (s.appear < 0.5) continue
    const x = toScreenX(s.x)
    const y = toScreenY(s.y)
    const d = Math.hypot(px - x, py - y)
    let score = d < radius ? d : Infinity
    if (s.visible && s.place) {
      const lx = x + s.place.dx
      const ly = y + s.place.dy
      if (px > lx - 8 && px < lx + s.w + 8 && py > ly - 8 && py < ly + s.h + 8) score = Math.min(score, radius * 0.6)
    }
    if (score < bestScore) {
      bestScore = score
      best = s.index
    }
  }
  return best
}

/* ---------- A memory ---------- */

function memoryCamera(s) {
  const z = clamp(Math.max(view.cam.z * 1.7, view.homeZ * 2.9), view.homeZ * 2, 4.2)
  const starY = safe.top + view.H * 0.12 + 34
  return { x: s.x, y: s.y - (starY - view.H / 2) / z, z }
}

function fillMemory(s) {
  els.date.textContent = s.date
  els.memoryTitle.textContent = s.title
  const text = s.text || (s.photos.length ? '' : world.empty ?? '')
  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim())
  els.text.replaceChildren(
    ...paragraphs.map((p) => {
      const el = document.createElement('p')
      el.textContent = p.trim()
      return el
    }),
  )
  const lines = text.split('\n')
  const verse = lines.length > 1 && lines.every((line) => line.length <= 64)
  els.text.classList.toggle('is-short', verse || (text.length < 160 && !text.includes('\n')))

  const gallery = s.photos.length > 2
  const urls = s.photos.map(photoUrl)
  els.photos.hidden = !s.photos.length
  els.photos.classList.toggle('is-gallery', gallery)
  els.photos.replaceChildren(
    ...urls.map((url, i) => {
      const figure = document.createElement('figure')
      figure.className = 'memory-photo'
      const img = document.createElement('img')
      img.alt = s.photos.length > 1 ? `${s.title} (${i + 1})` : s.title
      img.decoding = 'async'
      if (i > (gallery ? 5 : 1)) img.loading = 'lazy'
      img.addEventListener('load', () => figure.classList.add('is-loaded'))
      img.addEventListener('error', () => {
        console.warn(`Photo not found: ${img.src} — is it inside public/photos/?`)
        figure.remove()
      })
      img.src = url
      if (gallery) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'memory-photo-open'
        button.setAttribute('aria-label', `Foto ${i + 1} von ${urls.length} groß anzeigen`)
        button.addEventListener('click', () => openLightbox(urls, i))
        button.append(img)
        figure.append(button)
      } else {
        figure.append(img)
      }
      return figure
    }),
  )
}

/* ---------- One photo, full screen ---------- */

const lightbox = { urls: [], index: 0, opener: null }

function showLightboxPhoto(index) {
  const n = lightbox.urls.length
  lightbox.index = (index + n) % n
  els.lightboxImg.src = lightbox.urls[lightbox.index]
  els.lightboxCount.textContent = `${lightbox.index + 1} / ${n}`
  for (const k of [-1, 1]) new Image().src = lightbox.urls[(lightbox.index + k + n) % n]
}

function openLightbox(urls, index) {
  lightbox.urls = urls
  lightbox.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  showLightboxPhoto(index)
  els.lightbox.hidden = false
  els.memory.inert = true
  requestAnimationFrame(() => els.lightbox.classList.add('is-open'))
  els.lightbox.focus({ preventScroll: true })
}

function closeLightbox() {
  if (els.lightbox.hidden) return
  els.lightbox.classList.remove('is-open')
  els.lightbox.hidden = true
  els.memory.inert = false
  lightbox.opener?.focus({ preventScroll: true })
}

els.lightbox.querySelector('.lightbox-close').addEventListener('click', closeLightbox)
els.lightbox.querySelector('.lightbox-prev').addEventListener('click', () => showLightboxPhoto(lightbox.index - 1))
els.lightbox.querySelector('.lightbox-next').addEventListener('click', () => showLightboxPhoto(lightbox.index + 1))

let swipe = null
els.lightbox.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return
  swipe = { x: e.clientX, y: e.clientY }
})
els.lightbox.addEventListener('pointerup', (e) => {
  if (!swipe) return
  const dx = e.clientX - swipe.x
  const dy = e.clientY - swipe.y
  swipe = null
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) showLightboxPhoto(lightbox.index + (dx < 0 ? 1 : -1))
  else if (Math.abs(dy) > 80) closeLightbox()
  else if (Math.hypot(dx, dy) < 10 && e.target !== els.lightboxImg) closeLightbox()
})
els.lightbox.addEventListener('pointercancel', () => (swipe = null))

function openMemory(index, { fromHash = false } = {}) {
  const s = view.stars[index]
  if (!s || openIndex !== -1) return
  interacted = true
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  savedCam = flight && !closingMemory ? { ...flight.to } : { ...view.cam }
  velocity = { x: 0, y: 0 }
  openIndex = index
  memoryShown = false
  view.focusIndex = index
  view.hover = -1
  focusTarget = 1
  dimTarget = 1
  fillMemory(s)
  if (!fromHash) history.pushState({ star: index }, '', `#${world.starHash}-${index + 1}`)

  const target = memoryCamera(s)
  const now = performance.now() / 1000
  if (view.reduce) {
    flight = null
    view.cam = target
    memoryShowAt = now
  } else {
    fly(target, 2.1)
    memoryShowAt = now + 1.25
  }
}

function showMemory() {
  memoryShown = true
  els.scroll.scrollTop = 0
  view.glare = 1
  els.memory.classList.add('is-open')
  els.memory.setAttribute('aria-hidden', 'false')
  els.memory.inert = false
  els.universe.inert = true
  els.memory.focus({ preventScroll: true })
}

function closeMemory() {
  if (openIndex === -1 || closingMemory) return
  closeLightbox()
  closingMemory = true
  memoryShown = false
  view.glare = 1
  els.memory.classList.remove('is-open')
  els.memory.setAttribute('aria-hidden', 'true')
  els.memory.inert = true
  els.universe.inert = false
  focusTarget = 0
  dimTarget = 0
  if (/^#(star|reise)-\d+$/.test(window.location.hash)) {
    history.replaceState(null, '', window.location.pathname + window.location.search + world.hash)
  }

  const finish = () => {
    openIndex = -1
    closingMemory = false
    if (returnFocus?.classList.contains('star-label')) returnFocus.focus({ preventScroll: true })
    returnFocus = null
    const wanted = parseHash().world
    if (wanted !== world.name) switchWorld(wanted)
  }
  const back = savedCam ?? view.home
  if (view.reduce) {
    flight = null
    view.cam = { ...back }
    finish()
  } else {
    fly(back, 1.7, finish, 0.2)
  }
}

/** Closing through the browser history keeps the iPhone back-swipe working. */
function requestClose() {
  if (history.state && typeof history.state.star === 'number') history.back()
  else closeMemory()
}

window.addEventListener('popstate', () => {
  if (openIndex !== -1) {
    closeMemory()
    return
  }
  const target = parseHash().world
  if (target !== world.name) {
    worldPushed = false
    switchWorld(target)
  }
})

/** `#star-3` is a memory, `#erlebnisse` the trips, `#reise-2` a trip. */
function parseHash() {
  const hash = window.location.hash
  const match = /^#(star|reise)-(\d+)$/.exec(hash)
  const trips = hash === '#erlebnisse' || match?.[1] === 'reise'
  return { world: trips ? 'trips' : 'main', star: match ? Number(match[2]) - 1 : -1 }
}

/* ---------- Travelling between the two skies ---------- */

function applyWorldText() {
  document.title = world.title
  els.universe.setAttribute('aria-label', world.title)
  els.heading.textContent = world.title
  els.subtitle.textContent = world.subtitle
  els.closing.textContent = world.closing
  els.closing.hidden = !world.closing
  els.switch.textContent = world.switchLabel
  els.labels.setAttribute('aria-label', world.group)
  els.close.setAttribute('aria-label', world.back)
  els.back.textContent = world.back
}

function enterWorld(name) {
  world = WORLDS[name]
  view.stars = []
  applyWorldText()
  build()
  createLabels()
  scheduleIntro()
  measure()
  computeHome()
  interacted = false
  velocity = { x: 0, y: 0 }
  const home = view.home
  introStart = performance.now() / 1000
  if (view.reduce) {
    flight = null
    view.cam = { ...home }
  } else {
    view.cam = { x: home.x, y: home.y, z: home.z * 3 }
    fly(home, 1.7)
  }
  placeLabels()
  switching = false
  const wanted = parseHash().world
  if (wanted !== world.name) switchWorld(wanted)
}

function switchWorld(name) {
  // A memory that is still closing switches once it has finished.
  if (switching || openIndex !== -1 || name === world.name) return
  switching = true
  stopMotion()
  flight = null
  if (view.reduce) enterWorld(name)
  else fly({ ...view.cam, z: view.cam.z * 0.3 }, 0.9, () => enterWorld(name))
}

els.switch.addEventListener('click', () => {
  if (switching) return
  if (world.name === 'main') {
    history.pushState({ world: 'trips' }, '', WORLDS.trips.hash)
    worldPushed = true
    switchWorld('trips')
  } else if (worldPushed) {
    history.back()
  } else {
    history.replaceState(null, '', window.location.pathname + window.location.search)
    switchWorld('main')
  }
})

els.scroll.addEventListener('scroll', () => {
  view.glare = 1 - clamp(els.scroll.scrollTop / 240, 0, 0.8)
})

els.close.addEventListener('click', requestClose)
els.back.addEventListener('click', requestClose)
els.home.addEventListener('click', goHome)
window.addEventListener('keydown', (e) => {
  if (!els.lightbox.hidden) {
    if (e.key === 'Escape') closeLightbox()
    else if (e.key === 'ArrowLeft') showLightboxPhoto(lightbox.index - 1)
    else if (e.key === 'ArrowRight') showLightboxPhoto(lightbox.index + 1)
    return
  }
  if (e.key === 'Escape' && openIndex !== -1) requestClose()
})

/* ---------- Touch, mouse and trackpad ---------- */

const pointers = new Map()
let gesture = null
let lastTap = { t: 0, x: 0, y: 0 }

function onTap(x, y) {
  const moon = moonOnScreen()
  if (moon && Math.hypot(x - moon.x, y - moon.y) < moon.r + (coarsePointer ? 18 : 8)) {
    showMoonCaption()
    return
  }
  const hit = hitTest(x, y)
  if (hit !== -1) {
    openMemory(hit)
    return
  }
  const now = performance.now()
  if (now - lastTap.t < 330 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40) {
    lastTap.t = 0
    goHome()
  } else {
    lastTap = { t: now, x, y }
  }
}

els.universe.addEventListener('pointerdown', (e) => {
  if (openIndex !== -1 || switching || e.target.closest('.home, .world-switch')) return
  if (e.pointerType === 'mouse' && e.button !== 0) return
  try {
    els.universe.setPointerCapture(e.pointerId)
  } catch {
    /* The pointer may already be gone. */
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  stopMotion()
  if (pointers.size === 1) {
    gesture = { x: e.clientX, y: e.clientY, moved: false, multi: false }
  } else if (gesture) {
    gesture.multi = true
  }
})

els.universe.addEventListener('pointermove', (e) => {
  if (openIndex !== -1) return
  const prev = pointers.get(e.pointerId)

  if (!prev) {
    if (e.pointerType === 'mouse') {
      view.hover = hitTest(e.clientX, e.clientY)
      const moon = moonOnScreen()
      const onMoon = moon && Math.hypot(e.clientX - moon.x, e.clientY - moon.y) < moon.r + 8
      els.universe.style.cursor = view.hover === -1 && !onMoon ? 'grab' : 'pointer'
    }
    return
  }

  if (pointers.size === 1) {
    const dx = e.clientX - prev.x
    const dy = e.clientY - prev.y
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (!gesture.moved) {
      const threshold = e.pointerType === 'touch' ? 9 : 4
      if (Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) < threshold) return
      gesture.moved = true
      interacted = true
      view.hover = -1
      if (e.pointerType === 'mouse') els.universe.style.cursor = 'grabbing'
    }
    pan(dx, dy)
    const now = performance.now()
    const dt = Math.max(1, now - lastMoveAt) / 1000
    lastMoveAt = now
    velocity.x = lerp(velocity.x, dx / dt, 0.35)
    velocity.y = lerp(velocity.y, dy / dt, 0.35)
    return
  }

  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]
    const prevMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const prevDist = Math.hypot(a.x - b.x, a.y - b.y)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const [c, d] = [...pointers.values()]
    const mid = { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 }
    const dist = Math.hypot(c.x - d.x, c.y - d.y)
    if (prevDist > 0) zoomAt(mid.x, mid.y, dist / prevDist)
    pan(mid.x - prevMid.x, mid.y - prevMid.y)
    gesture.moved = true
    interacted = true
    velocity = { x: 0, y: 0 }
  }
})

function endPointer(e) {
  if (!pointers.has(e.pointerId)) return
  pointers.delete(e.pointerId)
  if (pointers.size > 0 || !gesture) return
  if (!gesture.moved && !gesture.multi && e.type === 'pointerup') {
    onTap(e.clientX, e.clientY)
  } else if (view.reduce || gesture.multi || performance.now() - lastMoveAt > 90) {
    velocity = { x: 0, y: 0 }
  }
  if (e.pointerType === 'mouse') els.universe.style.cursor = 'grab'
  gesture = null
}

els.universe.addEventListener('pointerup', endPointer)
els.universe.addEventListener('pointercancel', endPointer)
els.universe.addEventListener('pointerleave', () => {
  if (!pointers.size) view.hover = -1
})

els.universe.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    if (openIndex !== -1) return
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? view.H : 1
    const factor = Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.012 : 0.0016))
    stopMotion()
    interacted = true
    zoomAt(e.clientX, e.clientY, factor)
  },
  { passive: false },
)

for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false })
}

/* ---------- Every frame ---------- */

function updateIntro(elapsed) {
  view.reveal = easeOut(clamp(elapsed / 2.4, 0, 1))
  for (const s of view.stars) {
    const p = elapsed - s.at
    s.appear = easeOut(clamp(p / 0.9, 0, 1))
    s.line = view.reduce ? (p > 0 ? 1 : 0) : easeInOut(clamp((p - 0.1) / 1.2, 0, 1))
    s.born = s.newborn && !view.reduce ? clamp(p / 2.4, 0, 1) : 0
  }
}

function updateDom(elapsed) {
  const { W } = view
  const calm = openIndex === -1 && view.dim < 0.03 && !switching

  els.title.classList.toggle('is-visible', calm && elapsed > 0.3)
  els.title.style.transform = `translate3d(${(toScreenX(titleAnchor.x) - W / 2).toFixed(1)}px, ${(
    toScreenY(titleAnchor.y) - titleSize.h
  ).toFixed(1)}px, 0)`

  const b = view.bounds
  els.closing.classList.toggle('is-visible', calm && elapsed > lastStarAt + 2.2)
  els.closing.style.transform = `translate3d(${(toScreenX((b.minX + b.maxX) / 2) - closingSize.w / 2).toFixed(
    1,
  )}px, ${(toScreenY(b.maxY) + 62).toFixed(1)}px, 0)`

  const moon = moonOnScreen()
  const sinceCaption = performance.now() - moonCaptionUntil
  const captionOn = calm && !!moon && sinceCaption < 0
  els.moonCaption.classList.toggle('is-visible', captionOn)
  if (moon && sinceCaption < 1200) {
    const w = els.moonCaption.offsetWidth
    const x = clamp(moon.x - w / 2, safe.left + 8, W - safe.right - 8 - w)
    els.moonCaption.style.transform = `translate3d(${x.toFixed(1)}px, ${(moon.y + moon.r + 12).toFixed(1)}px, 0)`
  }

  for (const s of view.stars) {
    const visible = calm && !!s.place && s.appear > 0.6
    if (visible !== s.visible) {
      s.visible = visible
      s.el.classList.toggle('is-visible', visible)
    }
    s.el.classList.toggle('is-hover', s.index === view.hover)
    if (!s.place) continue
    const transform = `translate3d(${(toScreenX(s.x) + s.place.dx).toFixed(1)}px, ${(
      toScreenY(s.y) + s.place.dy
    ).toFixed(1)}px, 0)`
    if (transform !== s.transform) {
      s.transform = transform
      s.el.style.transform = transform
    }
  }

  const { cam, home, homeZ, H } = view
  const dx = (home.x - cam.x) * cam.z
  const dy = (home.y - cam.y) * cam.z
  const ratio = cam.z / homeZ
  const lost = Math.abs(dx) > W * 0.42 || Math.abs(dy) > H * 0.36 || ratio < 0.55 || ratio > 2.3
  els.home.classList.toggle('is-visible', calm && !flight && lost)
}

function frame(ms) {
  const now = ms / 1000
  const dt = clamp(now - lastFrame, 0, 0.05)
  lastFrame = now
  const elapsed = now - introStart
  const prevZ = view.cam.z

  updateIntro(elapsed)
  updateFlight(now)

  if (!flight && !pointers.size && Math.abs(velocity.x) + Math.abs(velocity.y) > 4) {
    pan(velocity.x * dt, velocity.y * dt)
    const decay = Math.exp(-dt * 4.2)
    velocity.x *= decay
    velocity.y *= decay
  }

  if (pendingHashStar !== -1 && elapsed > (view.reduce ? 0.3 : 1.6)) {
    const index = pendingHashStar
    pendingHashStar = -1
    if (view.stars[index]) openMemory(index, { fromHash: true })
  }
  if (openIndex !== -1 && !memoryShown && !closingMemory && now >= memoryShowAt) showMemory()

  const k = view.reduce ? 8 : dimTarget > view.dim ? 1.5 : 2.2
  view.dim += (dimTarget - view.dim) * (1 - Math.exp(-dt * k))
  view.focus += (focusTarget - view.focus) * (1 - Math.exp(-dt * (view.reduce ? 8 : 1.6)))
  if (openIndex === -1 && view.focus < 0.01) view.focusIndex = -1

  const zoomRate = dt > 0 ? Math.abs(Math.log(view.cam.z / prevZ)) / dt : 0
  const warpTarget = flight && !view.reduce ? clamp(zoomRate * 0.5, 0, 1) : 0
  view.warp += (warpTarget - view.warp) * Math.min(1, dt * 7)

  const drift = Math.abs(view.cam.x - placedAt.x) * view.cam.z
  if (Math.abs(Math.log(view.cam.z / placedAtZ)) > 0.04 || drift > 24) placeLabels()

  sky.draw(view, now, dt)
  updateDom(elapsed)
  requestAnimationFrame(frame)
}

/* ---------- Begin ---------- */

applyWorldText()
build()
createLabels()
scheduleIntro()
resize()
window.addEventListener('resize', resize)
document.fonts?.ready.then(() => {
  measure()
  computeHome()
  if (!interacted && openIndex === -1) view.cam = { ...view.home }
  placeLabels()
})
requestAnimationFrame((ms) => {
  introStart = ms / 1000
  lastFrame = introStart
  frame(ms)
})
