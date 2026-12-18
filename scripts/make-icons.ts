// Рисует иконки приложения (public/icon-512.png, icon-192.png, apple-touch-icon.png).
// Запуск: node node_modules/vite-node/vite-node.mjs scripts/make-icons.ts
// Тёмно-синий фон как у «Чистыми за день», белый зуб и перекрестие срезов (синяя и оранжевая линии).
import { writeFileSync } from 'node:fs';
import { zlibSync } from 'fflate';

type V = [number, number];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const hex = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

function smin(a: number, b: number, k: number) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k);
  return mix(b, a, h) - k * h * (1 - h);
}
const circle = (p: V, c: V, r: number) => Math.hypot(p[0] - c[0], p[1] - c[1]) - r;
function box(p: V, c: V, hw: number, hh: number, r: number) {
  const qx = Math.abs(p[0] - c[0]) - hw + r, qy = Math.abs(p[1] - c[1]) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
/** Корень: отрезок a→b, толщина от ra до rb. */
function root(p: V, a: V, b: V, ra: number, rb: number) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) - mix(ra, rb, t);
}

/** Зуб (моляр): коронка с двумя буграми и два корня. Меньше нуля — внутри. */
function tooth(p: V) {
  let d = box(p, [0.5, 0.42], 0.2, 0.12, 0.09);
  d = smin(d, circle(p, [0.405, 0.335], 0.1), 0.05);
  d = smin(d, circle(p, [0.595, 0.335], 0.1), 0.05);
  // ложбинка между буграми
  d = Math.max(d, -circle(p, [0.5, 0.215], 0.055));
  d = smin(d, root(p, [0.415, 0.5], [0.385, 0.775], 0.075, 0.03), 0.05);
  d = smin(d, root(p, [0.585, 0.5], [0.615, 0.775], 0.075, 0.03), 0.05);
  return d;
}

const NAVY = hex('#0b1b33'), NAVY2 = hex('#2a4470'), AX = hex('#4aa3ff'), SA = hex('#ffb547');

function shade(x: number, y: number): [number, number, number] {
  // фон: градиент сверху-слева вниз-вправо
  const t = clamp((x + y) / 2);
  let c: [number, number, number] = [0, 1, 2].map((i) => mix(NAVY2[i]!, NAVY[i]!, t)) as [number, number, number];
  const over = (col: [number, number, number], a: number) => { c = [0, 1, 2].map((i) => mix(c[i]!, col[i]!, a)) as [number, number, number]; };
  const td = tooth([x, y]);
  if (td < 0) over([255, 255, 255], 1);
  // линии перекрестия по зубу и чуть за его края
  const lw = 0.011;
  if (Math.abs(y - 0.46) < lw && x > 0.18 && x < 0.82) over(AX, 0.95);
  if (Math.abs(x - 0.5) < lw && y > 0.14 && y < 0.86) over(SA, 0.95);
  return c;
}

function crc32(buf: Uint8Array) {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set([...type].map((ch) => ch.charCodeAt(0)), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function png(size: number) {
  const S = 4; // 4×4 под-точки на точку — ровные края
  const raw = new Uint8Array(size * (size * 3 + 1));
  for (let py = 0; py < size; py++) {
    raw[py * (size * 3 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const c = shade((px + (sx + 0.5) / S) / size, (py + (sy + 0.5) / S) / size);
        for (let i = 0; i < 3; i++) acc[i]! += c[i]!;
      }
      const o = py * (size * 3 + 1) + 1 + px * 3;
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(acc[i]! / (S * S));
    }
  }
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, size); dv.setUint32(4, size); ihdr.set([8, 2, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw, { level: 9 })), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

for (const [name, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]] as const) {
  writeFileSync(`public/${name}`, png(size));
  console.log(name, size);
}
