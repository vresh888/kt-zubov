import type { Series } from './group';
import type { DicomImage } from './types';

/** Объём КТ: значения в HU, индекс x + y*nx + z*nx*ny, z — снизу вверх по пациенту. */
export interface Volume {
  nx: number;
  ny: number;
  nz: number;
  spacing: [number, number, number]; // мм по x, y, z
  data: Int16Array;
  lo: number; // окно по умолчанию: 1-й и 99,5-й процентили
  hi: number;
}

interface Layer { img: DicomImage; frame: number; key: number | undefined; order: number }

/** maxVoxels — предел для телефона: больше — объём уменьшается вдвое при сборке. */
export function buildVolume(series: Series, maxVoxels = 80_000_000, opts: { consume?: boolean } = {}): Volume {
  const v = build(series, maxVoxels, opts.consume ?? false);
  return v;
}

/** consume: отпускать пиксели слоя, как только он перенесён в объём (на телефоне слои и объём вместе не помещаются). */
function build(series: Series, maxVoxels: number, consume: boolean): Volume {
  const done = (l: Layer) => { if (consume && l.img.frames === 1) l.img.pixels = EMPTY; };
  // самый частый размер слоя; обзорные снимки другого размера отбрасываем
  const sizes = new Map<string, number>();
  for (const i of series.images) sizes.set(i.rows + 'x' + i.cols, (sizes.get(i.rows + 'x' + i.cols) ?? 0) + i.frames);
  const [size] = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]!;
  const imgs = series.images.filter((i) => i.rows + 'x' + i.cols === size);
  const { rows: ny, cols: nx } = imgs[0]!;

  const normal = normalOf(imgs[0]!.orientation);
  const layers: Layer[] = [];
  for (const img of imgs) {
    for (let f = 0; f < img.frames; f++) {
      const pos = img.framePositions?.[f] ?? (img.frames === 1 ? img.position : undefined);
      layers.push({ img, frame: f, key: pos ? dot(pos, normal) : undefined, order: img.instance * 100000 + f });
    }
  }
  const byPos = layers.every((l) => l.key !== undefined);
  layers.sort(byPos ? (a, b) => a.key! - b.key! : (a, b) => a.order - b.order);

  let dz = imgs[0]!.sliceGap ?? imgs[0]!.pixelSpacing?.[0] ?? 1;
  if (byPos && layers.length > 1) {
    const d = layers.slice(1).map((l, i) => l.key! - layers[i]!.key!).sort((a, b) => a - b);
    const m = d[Math.floor(d.length / 2)]!;
    if (m > 1e-6) dz = m;
  }

  const nz = layers.length, n = nx * ny;
  const ps = imgs[0]!.pixelSpacing ?? [1, 1];
  const value = (l: Layer, i: number) => l.img.pixels[l.frame * n + i]! * l.img.slope + l.img.intercept;

  if (n * nz <= maxVoxels) {
    const data = new Int16Array(n * nz);
    layers.forEach((l, z) => { for (let i = 0; i < n; i++) data[z * n + i] = clamp16(value(l, i)); done(l); });
    const [lo, hi] = percentiles(data, 0.01, 0.995);
    return { nx, ny, nz, spacing: [ps[1], ps[0], dz], data, lo, hi };
  }
  // Слой уже не больше 512×512 (большие уменьшены при чтении, open.ts) — вдвое уменьшаем только число слоёв.
  if (n <= 512 * 512) {
    const mz = nz >> 1, data = new Int16Array(n * mz);
    for (let z = 0; z < mz; z++) {
      const a = layers[2 * z]!, b = layers[2 * z + 1]!;
      for (let i = 0; i < n; i++) data[z * n + i] = clamp16((value(a, i) + value(b, i)) / 2);
      done(a); done(b);
    }
    const [lo, hi] = percentiles(data, 0.01, 0.995);
    return { nx, ny, nz: mz, spacing: [ps[1], ps[0], dz * 2], data, lo, hi };
  }
  // Слишком большой для телефона: сразу собираем уменьшенный вдвое (среднее 2×2×2), полный не держим в памяти.
  const mx = nx >> 1, my = ny >> 1, mz = nz >> 1, m = mx * my;
  const data = new Int16Array(m * mz), acc = new Float32Array(m);
  for (let z = 0; z < mz; z++) {
    acc.fill(0);
    for (const l of [layers[2 * z]!, layers[2 * z + 1]!])
      for (let y = 0; y < 2 * my; y++) for (let x = 0; x < 2 * mx; x++) acc[(x >> 1) + (y >> 1) * mx]! += value(l, x + y * nx);
    for (let i = 0; i < m; i++) data[z * m + i] = clamp16(acc[i]! / 8);
    done(layers[2 * z]!); done(layers[2 * z + 1]!);
  }
  const [lo, hi] = percentiles(data, 0.01, 0.995);
  return { nx: mx, ny: my, nz: mz, spacing: [ps[1] * 2, ps[0] * 2, dz * 2], data, lo, hi };
}

const EMPTY = new Int16Array(0);
const clamp16 = (v: number) => { const r = Math.round(v); return r < -32768 ? -32768 : r > 32767 ? 32767 : r; };

/** Уменьшение уже собранного объёма вдвое (среднее 2×2×2). */
export function halveVolume(v: Volume): Volume {
  const mx = v.nx >> 1, my = v.ny >> 1, mz = v.nz >> 1, data = new Int16Array(mx * my * mz);
  for (let z = 0; z < mz; z++) for (let y = 0; y < my; y++) for (let x = 0; x < mx; x++) {
    let s = 0;
    for (let k = 0; k < 8; k++) s += v.data[(2 * x + (k & 1)) + (2 * y + ((k >> 1) & 1)) * v.nx + (2 * z + (k >> 2)) * v.nx * v.ny]!;
    data[x + y * mx + z * mx * my] = clamp16(s / 8);
  }
  return { ...v, nx: mx, ny: my, nz: mz, spacing: [v.spacing[0] * 2, v.spacing[1] * 2, v.spacing[2] * 2], data };
}

/** Направление «вверх по пациенту» для слоёв: перпендикуляр к слою, развёрнутый к голове (+z). */
function normalOf(o: number[] | undefined): [number, number, number] {
  if (!o || o.length < 6) return [0, 0, 1];
  const [a, b, c, d, e, f] = o as [number, number, number, number, number, number];
  const n: [number, number, number] = [b * f - c * e, c * d - a * f, a * e - b * d];
  if (Math.hypot(...n) < 1e-6) return [0, 0, 1];
  // слой, нормаль которого смотрит вниз, разворачиваем
  return n[2] < 0 ? [-n[0], -n[1], -n[2]] : n;
}

const dot = (p: [number, number, number], n: [number, number, number]) => p[0] * n[0] + p[1] * n[1] + p[2] * n[2];

function percentiles(data: Int16Array, a: number, b: number): [number, number] {
  const step = Math.max(1, Math.floor(data.length / 200000));
  const s: number[] = [];
  for (let i = 0; i < data.length; i += step) s.push(data[i]!);
  s.sort((x, y) => x - y);
  return [s[Math.floor(a * (s.length - 1))]!, s[Math.ceil(b * (s.length - 1))]!];
}
