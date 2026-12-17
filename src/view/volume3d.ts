import type { Volume } from '../dicom/volume';

export interface Volume3d {
  data: Uint8Array; // 0…255 по окну lo…hi
  nx: number;
  ny: number;
  nz: number;
  box: [number, number, number]; // размеры в мм, длинная сторона = 1
}

/**
 * Копия объёма для 3D: не больше max вокселей по длинной стороне (видеокарте телефона так легче),
 * значения окна lo…hi → 0…255, затем лёгкое сглаживание (иначе поверхность «в кубиках» и в шуме).
 */
export function prepare3d(v: Volume, max = 192, smoothPasses = 2): Volume3d {
  const f = Math.max(1, Math.ceil(Math.max(v.nx, v.ny, v.nz) / max));
  const nx = Math.max(1, Math.floor(v.nx / f)), ny = Math.max(1, Math.floor(v.ny / f)), nz = Math.max(1, Math.floor(v.nz / f));
  let buf = new Float32Array(nx * ny * nz);
  // окно: от фона до самых плотных точек (эмаль, пломбы) — так пороги «кость» и «зубы» не зависят от аппарата
  const top = topValue(v.data);
  const k = 255 / Math.max(1, top - v.lo), inv = 1 / (f * f * f);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    let s = 0;
    for (let dz = 0; dz < f; dz++) for (let dy = 0; dy < f; dy++) {
      const row = (x * f) + (y * f + dy) * v.nx + (z * f + dz) * v.nx * v.ny;
      for (let dx = 0; dx < f; dx++) s += v.data[row + dx]!;
    }
    buf[x + y * nx + z * nx * ny] = (s * inv - v.lo) * k;
  }
  for (let p = 0; p < smoothPasses; p++)
    for (const [st, n] of [[1, nx], [nx, ny], [nx * ny, nz]] as const) {
      const out = new Float32Array(buf.length);
      for (let i = 0; i < buf.length; i++) {
        const c = Math.floor(i / st) % n;
        out[i] = (2 * buf[i]! + (c > 0 ? buf[i - st]! : buf[i]!) + (c < n - 1 ? buf[i + st]! : buf[i]!)) / 4;
      }
      buf = out;
    }
  const data = new Uint8Array(buf.length);
  for (let i = 0; i < buf.length; i++) data[i] = Math.max(0, Math.min(255, Math.round(buf[i]!)));
  const mm = [v.nx * v.spacing[0], v.ny * v.spacing[1], v.nz * v.spacing[2]], m = Math.max(...mm);
  return { data, nx, ny, nz, box: [mm[0]! / m, mm[1]! / m, mm[2]! / m] };
}

/** 99,9-й процентиль — самое плотное, не считая единичных выбросов (металл). */
function topValue(d: Int16Array): number {
  const step = Math.max(1, Math.floor(d.length / 200000)), s: number[] = [];
  for (let i = 0; i < d.length; i += step) s.push(d[i]!);
  s.sort((a, b) => a - b);
  return s[Math.floor(0.999 * (s.length - 1))] ?? 1;
}
