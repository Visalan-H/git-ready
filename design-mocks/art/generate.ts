// Generates four layered landscape illustrations in a woodblock-print manner.
// Usage: bun gen-art.ts <outdir>
import { writeFileSync, mkdirSync } from 'node:fs';

const W = 1600, H = 1000;
const out = process.argv[2] ?? '.';
mkdirSync(out, { recursive: true });

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

// A ridge line from summed sines plus seeded jitter, closed down to the bottom edge.
function ridge(seed: number, base: number, amp: number, opts: { peaks?: number; sharp?: number; step?: number } = {}) {
  const r = rng(seed);
  const waves = Array.from({ length: 5 }, (_, i) => ({
    f: (opts.peaks ?? 1.5) * (i + 1) * (0.6 + r() * 0.8),
    p: r() * Math.PI * 2,
    a: amp / (i + 1) ** (opts.sharp ?? 1.1),
  }));
  const step = opts.step ?? 16;
  const pts: string[] = [];
  for (let x = -20; x <= W + 20; x += step) {
    let y = base;
    for (const w of waves) y -= w.a * Math.sin((x / W) * Math.PI * 2 * w.f + w.p);
    y += (r() - 0.5) * amp * 0.06;
    pts.push(`${x.toFixed(0)},${y.toFixed(1)}`);
  }
  return `M-20,${H + 20} L${pts.join(' L')} L${W + 20},${H + 20} Z`;
}

// A single sharp peak, for the wave scene.
function peak(cx: number, top: number, half: number, base: number) {
  return `M${cx - half * 1.6},${base} C${cx - half * 0.7},${base - (base - top) * 0.55} ${cx - half * 0.25},${top + 6} ${cx},${top} C${cx + half * 0.25},${top + 6} ${cx + half * 0.7},${base - (base - top) * 0.55} ${cx + half * 1.6},${base} Z`;
}
function snowcap(cx: number, top: number, half: number, base: number) {
  const d = (base - top) * 0.28;
  const y = top + d;
  return `M${cx - half * 0.36},${y} C${cx - half * 0.2},${top + d * 0.4} ${cx - half * 0.1},${top + 3} ${cx},${top} C${cx + half * 0.1},${top + 3} ${cx + half * 0.2},${top + d * 0.4} ${cx + half * 0.36},${y} L${cx + half * 0.22},${y - 8} L${cx + half * 0.1},${y + 6} L${cx - half * 0.02},${y - 6} L${cx - half * 0.14},${y + 8} L${cx - half * 0.26},${y - 4} Z`;
}

// Mist bands: long rounded horizontal strips, as in ukiyo-e skies.
function bands(seed: number, rows: { y: number; n: number; h: number }[], fill: string, opacity = 1) {
  const r = rng(seed);
  let s = '';
  for (const row of rows) {
    for (let i = 0; i < row.n; i++) {
      const w = 180 + r() * 380;
      const x = r() * (W + 200) - 100;
      const y = row.y + (r() - 0.5) * 40;
      const h = row.h * (0.7 + r() * 0.6);
      s += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" rx="${(h / 2).toFixed(1)}" fill="${fill}" opacity="${opacity}"/>`;
    }
  }
  return s;
}

function stars(seed: number, n: number, maxY: number, fill: string) {
  const r = rng(seed);
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = r() * W, y = r() * maxY, rad = r() < 0.08 ? 1.9 : 0.6 + r() * 0.9;
    s += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${rad.toFixed(1)}" fill="${fill}" opacity="${(0.35 + r() * 0.6).toFixed(2)}"/>`;
  }
  return s;
}

// Pines on a ridge, drawn as stacked triangles.
function pines(seed: number, n: number, x0: number, x1: number, yFn: (x: number) => number, size: number, fill: string) {
  const r = rng(seed);
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0);
    const y = yFn(x);
    const h = size * (0.6 + r() * 0.7);
    const w = h * 0.36;
    s += `<path d="M${x},${y - h} L${x + w},${y - h * 0.35} L${x + w * 0.45},${y - h * 0.4} L${x + w * 1.2},${y} L${x - w * 1.2},${y} L${x - w * 0.45},${y - h * 0.4} L${x - w},${y - h * 0.35} Z" fill="${fill}"/>`;
  }
  return s;
}

const defs = (extra = '') => `<defs>
  <filter id="paper" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="3" seed="7" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 .5  0 0 0 0 .45  0 0 0 0 .4  0 0 0 .55 -.2"/>
    <feComposite in2="SourceGraphic" operator="in"/>
  </filter>
  <filter id="ink" x="-5%" y="-5%" width="110%" height="110%">
    <feTurbulence type="fractalNoise" baseFrequency=".012 .03" numOctaves="2" seed="3" result="w"/>
    <feDisplacementMap in="SourceGraphic" in2="w" scale="14" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <filter id="wash" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".004 .02" numOctaves="3" seed="11" result="w"/>
    <feColorMatrix in="w" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .35 -.1"/>
    <feComposite in2="SourceGraphic" operator="in"/>
  </filter>
  ${extra}
</defs>`;

const grain = `<rect width="${W}" height="${H}" fill="#fff" filter="url(#paper)" opacity=".5" style="mix-blend-mode:multiply"/>
<rect width="${W}" height="${H}" fill="#fff" filter="url(#wash)" opacity=".25" style="mix-blend-mode:soft-light"/>`;

function svg(body: string, extraDefs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${defs(extraDefs)}${body}${grain}</svg>\n`;
}

function sky(id: string, stops: [number, string][]) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
}

// 1. Dusk: violet sky over layered ridges and a still lake. The default theme.
const dusk = svg(
  `<rect width="${W}" height="${H}" fill="url(#sky)"/>
  ${stars(5, 160, 420, '#efe6ff')}
  <mask id="moon"><rect width="${W}" height="${H}" fill="#fff"/><circle cx="1370" cy="166" r="44" fill="#000"/></mask>
  <circle cx="1350" cy="180" r="46" fill="#fbe6d6" mask="url(#moon)"/>
  <g filter="url(#ink)">
    ${bands(21, [{ y: 470, n: 5, h: 20 }, { y: 530, n: 6, h: 24 }], '#c98aa8', 0.5)}
    ${bands(22, [{ y: 590, n: 6, h: 28 }, { y: 630, n: 5, h: 24 }], '#e9a993', 0.6)}
    <path d="${ridge(31, 640, 150, { peaks: 1.2, sharp: 1.4 })}" fill="#7d5296"/>
    <path d="${ridge(32, 700, 110, { peaks: 1.7, sharp: 1.2 })}" fill="#5c3c82"/>
    <path d="${ridge(33, 770, 80, { peaks: 2.3 })}" fill="#3f2a68"/>
    <rect x="-20" y="800" width="${W + 40}" height="220" fill="#2a1d4a"/>
    ${bands(41, [{ y: 820, n: 7, h: 4 }, { y: 860, n: 8, h: 3 }, { y: 910, n: 9, h: 3 }], '#c98aa8', 0.45)}
    <path d="${ridge(34, 880, 40, { peaks: 3.1 })}" fill="#1c1433" opacity=".0"/>
    ${pines(51, 9, 40, 380, () => 820, 90, '#1c1433')}
    ${pines(52, 7, 1240, 1580, () => 820, 80, '#1c1433')}
  </g>`,
  sky('sky', [[0, '#1d1545'], [0.35, '#3a2770'], [0.6, '#7a4d8c'], [0.78, '#c47d96'], [0.88, '#e8a58c']]),
);

// 2. Night: indigo peaks with snow under a large amber moon.
const night = svg(
  `<rect width="${W}" height="${H}" fill="url(#sky)"/>
  ${stars(8, 220, 520, '#fff4dc')}
  <circle cx="230" cy="200" r="100" fill="#f6d38c"/>
  <circle cx="230" cy="200" r="210" fill="url(#halo)"/>
  <g filter="url(#ink)">
    ${bands(61, [{ y: 360, n: 5, h: 20 }, { y: 430, n: 4, h: 24 }], '#2c3a62', 0.8)}
    <path d="${peak(1000, 300, 260, 760)}" fill="#33416a"/>
    <path d="${snowcap(1000, 300, 260, 760)}" fill="#e8ecf4"/>
    <path d="${peak(1330, 420, 200, 760)}" fill="#26315a"/>
    <path d="${snowcap(1330, 420, 200, 760)}" fill="#cdd5e6"/>
    <path d="${ridge(71, 700, 70, { peaks: 1.8 })}" fill="#1b2446"/>
    <path d="${ridge(72, 790, 50, { peaks: 2.6 })}" fill="#121935"/>
    ${bands(73, [{ y: 690, n: 6, h: 24 }], '#3b4a78', 0.6)}
    ${pines(74, 14, 0, 1600, () => 860, 70, '#0b1024')}
    <rect x="-20" y="860" width="${W + 40}" height="160" fill="#0b1024"/>
    ${bands(75, [{ y: 900, n: 6, h: 3 }, { y: 940, n: 7, h: 3 }], '#f6d38c', 0.35)}
  </g>`,
  sky('sky', [[0, '#070a18'], [0.5, '#121a38'], [1, '#26335c']]) +
    '<radialGradient id="halo"><stop offset=".45" stop-color="#f6d38c" stop-opacity=".22"/><stop offset="1" stop-color="#f6d38c" stop-opacity="0"/></radialGradient>',
);

// 3. Wave: a light scene. Prussian blue swell, cream sky, a distant peak and red sun.
function wave(seed: number, base: number, amp: number, n: number) {
  const r = rng(seed);
  let d = `M-40,${H + 20} L-40,${base}`;
  const seg = (W + 80) / n;
  for (let i = 0; i < n; i++) {
    const x = -40 + i * seg;
    const a = amp * (0.7 + r() * 0.6);
    d += ` C${x + seg * 0.25},${base - a} ${x + seg * 0.55},${base - a * 1.1} ${x + seg * 0.7},${base - a * 0.6}`;
    d += ` C${x + seg * 0.62},${base - a * 0.3} ${x + seg * 0.8},${base - a * 0.15} ${x + seg},${base}`;
  }
  return d + ` L${W + 40},${H + 20} Z`;
}
function foam(seed: number, base: number, amp: number, n: number, fill: string) {
  const r = rng(seed);
  let s = '';
  const seg = (W + 80) / n;
  for (let i = 0; i < n; i++) {
    const x = -40 + i * seg + seg * 0.55;
    const y = base - amp * 0.95;
    for (let k = 0; k < 6; k++) s += `<circle cx="${(x + (r() - 0.3) * 40).toFixed(0)}" cy="${(y + r() * 26).toFixed(0)}" r="${(3 + r() * 6).toFixed(1)}" fill="${fill}"/>`;
  }
  return s;
}
const waveArt = svg(
  `<rect width="${W}" height="${H}" fill="url(#sky)"/>
  <circle cx="1380" cy="230" r="70" fill="#c4572e"/>
  <g filter="url(#ink)">
    ${bands(81, [{ y: 480, n: 4, h: 22 }], '#f3e6cf', 0.9)}
    <path d="${peak(560, 360, 180, 640)}" fill="#6f8aa6"/>
    <path d="${snowcap(560, 360, 180, 640)}" fill="#f8f1e3"/>
    ${bands(82, [{ y: 560, n: 6, h: 26 }], '#efe1c6', 0.95)}
    <path d="${wave(83, 650, 60, 7)}" fill="#3f6d93"/>
    ${foam(84, 650, 60, 7, '#f5ecdc')}
    <path d="${wave(85, 760, 90, 5)}" fill="#24507a"/>
    ${foam(86, 760, 90, 5, '#f5ecdc')}
    <path d="${wave(87, 890, 120, 4)}" fill="#163a5f"/>
    ${foam(88, 890, 120, 4, '#f5ecdc')}
  </g>`,
  sky('sky', [[0, '#e9d7b6'], [0.6, '#f2e6cf'], [1, '#f6eedd']]),
);

// 4. Desert: layered mesas and dunes at sundown, warm and painterly.
function mesa(x: number, top: number, w: number, base: number) {
  const s = w * 0.12;
  return `M${x - s},${base} L${x},${top + 8} Q${x + 4},${top} ${x + 18},${top} L${x + w - 18},${top} Q${x + w - 4},${top} ${x + w},${top + 8} L${x + w + s},${base} Z`;
}
const desert = svg(
  `<rect width="${W}" height="${H}" fill="url(#sky)"/>
  <circle cx="800" cy="520" r="110" fill="#f4c27a"/>
  <g filter="url(#ink)">
    ${bands(91, [{ y: 250, n: 5, h: 20 }, { y: 340, n: 6, h: 24 }, { y: 430, n: 4, h: 18 }], '#e6a46f', 0.55)}
    <path d="${mesa(160, 430, 360, 680)}" fill="#a2563a"/>
    <path d="${mesa(1060, 400, 300, 680)}" fill="#8f4a33"/>
    <path d="${mesa(1380, 480, 160, 680)}" fill="#a2563a"/>
    <path d="${ridge(92, 660, 30, { peaks: 1.4 })}" fill="#c06e45"/>
    <path d="${ridge(93, 740, 50, { peaks: 1.1 })}" fill="#9a5136"/>
    <path d="${ridge(94, 840, 70, { peaks: 0.9 })}" fill="#6e3826"/>
    <path d="${ridge(95, 940, 60, { peaks: 1.3 })}" fill="#3e2219"/>
  </g>`,
  sky('sky', [[0, '#2b1f2e'], [0.35, '#6b3a3f'], [0.62, '#c46d4f'], [0.8, '#eaa265']]),
);

for (const [name, s] of Object.entries({ dusk, night, wave: waveArt, desert })) {
  writeFileSync(`${out}/${name}.svg`, s);
  console.log(name, (s.length / 1024).toFixed(1) + 'KB');
}
