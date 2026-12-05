const TAU = Math.PI * 2
const SYNODIC_MONTH = 29.530588853
const KNOWN_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14)

/** Where the real moon is in its cycle tonight: 0 new, 0.5 full. */
export function moonPhase(date = new Date()) {
  const days = (date.getTime() - KNOWN_NEW_MOON) / 86400000
  const phase = (((days / SYNODIC_MONTH) % 1) + 1) % 1
  const names = [
    [0.034, 'Neumond'],
    [0.216, 'Zunehmende Sichel'],
    [0.284, 'Erstes Viertel'],
    [0.466, 'Zunehmender Mond'],
    [0.534, 'Vollmond'],
    [0.716, 'Abnehmender Mond'],
    [0.784, 'Letztes Viertel'],
    [0.966, 'Abnehmende Sichel'],
    [1, 'Neumond'],
  ]
  return {
    phase,
    light: (1 - Math.cos(phase * TAU)) / 2,
    name: names.find(([end]) => phase < end)[1],
  }
}

/** The moon as seen from the northern hemisphere: waxing on the right. */
export function drawMoon(ctx, x, y, r, moon, alpha, halo) {
  const { phase, light } = moon
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = alpha * (0.08 + 0.3 * light)
  const h = r * 5
  ctx.drawImage(halo, x - h, y - h, h * 2, h * 2)
  ctx.globalCompositeOperation = 'source-over'

  // The unlit side still glows faintly with earthshine.
  ctx.globalAlpha = alpha
  ctx.fillStyle = 'rgba(150,160,210,0.13)'
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fill()
  if (light < 0.015) return

  const k = Math.cos(phase * TAU)
  ctx.save()
  ctx.translate(x, y)
  if (phase > 0.5) ctx.scale(-1, 1)
  ctx.beginPath()
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2)
  ctx.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0)
  ctx.closePath()
  const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r)
  grad.addColorStop(0, 'rgb(252,248,236)')
  grad.addColorStop(1, 'rgb(222,214,196)')
  ctx.fillStyle = grad
  ctx.fill()
  ctx.clip()
  ctx.fillStyle = 'rgba(150,140,120,0.16)'
  for (const [cx, cy, cr] of [
    [-0.35, -0.2, 0.22],
    [0.25, 0.3, 0.16],
    [0.1, -0.45, 0.12],
    [-0.15, 0.45, 0.1],
    [0.45, -0.1, 0.09],
  ]) {
    ctx.beginPath()
    ctx.arc(cx * r * (phase > 0.5 ? -1 : 1), cy * r, cr * r, 0, TAU)
    ctx.fill()
  }
  ctx.restore()
}

/* Right ascension (hours), declination (degrees), magnitude, optional colour. */
const SIGNS = {
  virgo: {
    name: 'Jungfrau',
    stars: [
      [11.845, 1.76, 3.6],
      [12.332, -0.67, 3.9],
      [12.694, -1.45, 2.7],
      [12.927, 3.4, 3.4],
      [13.036, 10.96, 2.8],
      [13.165, -5.54, 4.4],
      [13.42, -11.16, 1.0, '214,226,255'],
      [13.578, -0.6, 3.4],
      [14.267, -6.0, 4.1],
      [14.718, -5.66, 3.9],
      [14.77, 1.89, 3.7],
    ],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5], [5, 6], [3, 7], [7, 8], [8, 9], [7, 10]],
  },
  scorpio: {
    name: 'Skorpion',
    stars: [
      [16.09, -19.81, 2.6],
      [16.006, -22.62, 2.3],
      [15.981, -26.11, 2.9],
      [16.353, -25.59, 2.9],
      [16.49, -26.43, 1.0, '255,178,148'],
      [16.598, -28.22, 2.8],
      [16.836, -34.29, 2.3],
      [16.864, -38.05, 3.0],
      [16.909, -42.36, 3.6],
      [17.203, -43.24, 3.3],
      [17.622, -43.0, 1.9],
      [17.793, -40.13, 3.0],
      [17.708, -39.03, 2.4],
      [17.56, -37.1, 1.6],
    ],
    lines: [[0, 1], [1, 2], [1, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12], [12, 13]],
  },
}

/** A real constellation, centred on (cx, cy), in universe units. */
function constellation(sign, person, cx, cy, scale) {
  const { name, stars, lines } = SIGNS[sign]
  const ras = stars.map((s) => s[0] * 15)
  const decs = stars.map((s) => s[1])
  const ra0 = (Math.min(...ras) + Math.max(...ras)) / 2
  const dec0 = (Math.min(...decs) + Math.max(...decs)) / 2
  const squeeze = Math.cos((dec0 * Math.PI) / 180)
  const points = stars.map(([ra, dec, mag, color], i) => ({
    // East is on the left when looking up at the sky.
    x: cx - (ra * 15 - ra0) * squeeze * scale,
    y: cy - (dec - dec0) * scale,
    size: Math.max(0.7, 2.6 - mag * 0.45),
    color: color ?? '226,224,255',
    phase: i * 1.7,
  }))
  const ys = points.map((p) => p.y)
  return {
    name,
    person,
    points,
    lines,
    label: { x: cx, y: Math.max(...ys) },
    halfWidth: (Math.max(...ras) - Math.min(...ras)) * squeeze * scale * 0.5,
  }
}

/**
 * Theo's Virgo and Rafael's Scorpio: either side of our memories on wide
 * screens, side by side below them on narrow ones.
 */
export function zodiacFor(bounds, portrait) {
  const scale = portrait ? 4.2 : 4.6
  const height = bounds.maxY - bounds.minY
  const virgo = constellation('virgo', 'Theo', 0, 0, scale)
  const scorpio = constellation('scorpio', 'Rafael', 0, 0, scale)
  const place = (c, x, y) => {
    for (const p of c.points) {
      p.x += x
      p.y += y
    }
    c.label.x += x
    c.label.y += y
    return c
  }
  if (portrait) {
    const mid = (bounds.minX + bounds.maxX) / 2
    const y = bounds.maxY + 300
    const gap = 50
    const total = virgo.halfWidth * 2 + gap + scorpio.halfWidth * 2
    return [
      place(virgo, mid - total / 2 + virgo.halfWidth, y),
      place(scorpio, mid + total / 2 - scorpio.halfWidth, y),
    ]
  }
  return [
    place(virgo, bounds.minX - 70 - virgo.halfWidth, bounds.minY + height * 0.15),
    place(scorpio, bounds.maxX + 70 + scorpio.halfWidth, bounds.maxY - height * 0.3),
  ]
}
