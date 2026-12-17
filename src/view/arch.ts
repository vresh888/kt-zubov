import type { Volume } from '../dicom/volume';
import { sampleMm, type Plane } from './mpr';

/** Линия дуги зубов на виде сверху: y = a + b·x + c·x² (мм), от x0 до x1. */
export interface Arch { a: number; b: number; c: number; x0: number; x1: number; z: number } // z — слой, где зубов больше всего

export interface ArchPoint { x: number; y: number; nx: number; ny: number; s: number } // нормаль наружу (к губам и щекам)

/**
 * Находит дугу: проекция сверху по максимуму, берутся самые плотные точки (зубы — самое плотное в КТ),
 * через них — парабола; точки далеко от неё (позвоночник, кости черепа) отбрасываются, парабола пересчитывается.
 */
export function fitArch(v: Volume): Arch {
  const { nx, ny, nz } = v, n = nx * ny;
  const mip = new Int16Array(n).fill(-32768);
  for (let z = 0; z < nz; z++) for (let i = 0; i < n; i++) { const d = v.data[z * n + i]!; if (d > mip[i]!) mip[i] = d; }
  const sorted = Float32Array.from(mip).sort();
  const thr = Math.max(sorted[Math.floor(n * 0.97)]!, sorted[0]! + 1);
  // в каждом столбце — первая спереди плотная полоса: это дуга зубов (позвоночник и череп всегда дальше)
  let pts: [number, number][] = [];
  for (let x = 0; x < nx; x++) {
    let y = 0;
    while (y < ny && mip[x + y * nx]! < thr) y++;
    if (y === ny) continue;
    const start = y;
    while (y < ny && mip[x + y * nx]! >= thr) y++;
    pts.push([(x + 0.5) * v.spacing[0], ((start + y) / 2) * v.spacing[1]]);
  }
  let fit = solve(pts);
  for (let k = 0; k < 6; k++) {
    // разброс по медиане (не по среднему): кучка далёких точек не раздувает допуск
    const res = pts.map(([x, y]) => Math.abs(y - (fit[0] + fit[1] * x + fit[2] * x * x)));
    const mad = [...res].sort((a, b) => a - b)[Math.floor(res.length / 2)] ?? 1;
    const tol = Math.max(1, 3 * 1.4826 * mad);
    const keep = pts.filter((_, i) => res[i]! <= tol);
    if (keep.length < 3 || keep.length === pts.length) break;
    pts = keep;
    fit = solve(pts);
  }
  // уточнение: каждую точку дуги сдвигаем к середине плотного поперёк дуги (иначе по бокам линия идёт по щёчному краю зубов)
  const mipAt = (xm: number, ym: number) => {
    const x = Math.floor(xm / v.spacing[0]), y = Math.floor(ym / v.spacing[1]);
    return x < 0 || y < 0 || x >= nx || y >= ny ? -32768 : mip[x + y * nx]!;
  };
  for (let it = 0; it < 2; it++) {
    const xs0 = pts.map((p) => p[0]);
    const cur: Arch = { a: fit[0], b: fit[1], c: fit[2], x0: Math.min(...xs0), x1: Math.max(...xs0), z: 0 };
    const moved: [number, number][] = [];
    for (const p of archPoints(cur, 1)) {
      let sum = 0, cnt = 0;
      for (let t = -8; t <= 8; t += 0.25) if (mipAt(p.x + p.nx * t, p.y + p.ny * t) >= thr) { sum += t; cnt++; }
      if (cnt) moved.push([p.x + p.nx * (sum / cnt), p.y + p.ny * (sum / cnt)]);
    }
    if (moved.length < 5) break;
    pts = moved;
    fit = solve(pts);
  }
  // слой с наибольшим числом плотных точек — для вида сверху с линией дуги
  let z = 0, best = -1;
  for (let k = 0; k < nz; k++) { let c = 0; for (let i = 0; i < n; i++) if (v.data[k * n + i]! >= thr) c++; if (c > best) { best = c; z = k; } }
  const xs = pts.map((p) => p[0]);
  const x0 = Math.max(0, Math.min(...xs) - 2), x1 = Math.min(nx * v.spacing[0], Math.max(...xs) + 2);
  return { a: fit[0], b: fit[1], c: fit[2], x0, x1, z };
}

/** Наименьшие квадраты для y = a + b x + c x². */
function solve(pts: [number, number][]): [number, number, number] {
  // считаем относительно середины по x, иначе большие степени x съедают точность
  const m = pts.reduce((s, p) => s + p[0], 0) / Math.max(1, pts.length);
  const [a, b, c] = solveCentered(pts.map(([x, y]) => [x - m, y]));
  return [a - b * m + c * m * m, b - 2 * c * m, c];
}

function solveCentered(pts: [number, number][]): [number, number, number] {
  const S = new Array(5).fill(0), T = [0, 0, 0];
  for (const [x, y] of pts) { let p = 1; for (let k = 0; k < 5; k++) { S[k] += p; if (k < 3) T[k]! += p * y; p *= x; } }
  const M = [[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]] as number[][];
  const det = (m: number[][]) => m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) - m[0]![1]! * (m[1]![0]! * m[2]![2]! - m[1]![2]! * m[2]![0]!) + m[0]![2]! * (m[1]![0]! * m[2]![1]! - m[1]![1]! * m[2]![0]!);
  const D = det(M);
  if (Math.abs(D) < 1e-12) return [pts.reduce((s, p) => s + p[1], 0) / Math.max(1, pts.length), 0, 0];
  const col = (j: number) => M.map((r, i) => r.map((v, k) => (k === j ? T[i]! : v)));
  return [det(col(0)) / D, det(col(1)) / D, det(col(2)) / D];
}

/** Точки вдоль дуги через каждые step мм, от правой стороны пациента (слева на картинке) к левой. */
export function archPoints(arch: Arch, step: number): ArchPoint[] {
  const out: ArchPoint[] = [];
  const fine = step / 20;
  let s = 0, next = 0, px = arch.x0, py = yAt(arch, px);
  for (let x = arch.x0; x <= arch.x1; x += fine) {
    const y = yAt(arch, x);
    s += Math.hypot(x - px, y - py);
    px = x; py = y;
    if (s + 1e-9 >= next) {
      const dy = arch.b + 2 * arch.c * x, l = Math.hypot(1, dy);
      out.push({ x, y, nx: dy / l, ny: -1 / l, s });
      next += step;
    }
  }
  return out;
}

export const yAt = (a: Arch, x: number) => a.a + a.b * x + a.c * x * x;
export const archLength = (a: Arch) => { const p = archPoints(a, 0.25); return p[p.length - 1]!.s; };
const stepOf = (v: Volume) => Math.min(v.spacing[0], v.spacing[1]);

/** Панорама: развёртка вдоль дуги, по каждой точке — среднее по толщине slabMm поперёк дуги. Верх — верх пациента. */
export function panorama(v: Volume, arch: Arch, slabMm = 12): Plane {
  const step = stepOf(v), pts = archPoints(arch, step), w = pts.length, h = v.nz, sz = v.spacing[2];
  const k = Math.max(3, Math.round(slabMm / step / 2)) | 1, values = new Float32Array(w * h);
  for (let c = 0; c < w; c++) {
    const p = pts[c]!;
    for (let r = 0; r < h; r++) {
      const zm = (h - 1 - r + 0.5) * sz;
      let sum = 0;
      for (let q = 0; q < k; q++) { const t = -slabMm / 2 + (slabMm * (q + 0.5)) / k; sum += sampleMm(v, p.x + p.nx * t, p.y + p.ny * t, zm); }
      values[c + r * w] = sum / k;
    }
  }
  return { w, h, values, mmW: w * step, mmH: h * sz };
}

/** Поперечный срез в точке дуги sMm: слева — язык, справа — щека; верх — верх пациента. */
export function crossSection(v: Volume, arch: Arch, sMm: number, halfMm = 15): Plane {
  const step = stepOf(v), pts = archPoints(arch, step / 2);
  const p = pts.reduce((b, q) => (Math.abs(q.s - sMm) < Math.abs(b.s - sMm) ? q : b), pts[0]!);
  const w = Math.max(2, Math.round((2 * halfMm) / step)), h = v.nz, sz = v.spacing[2], values = new Float32Array(w * h);
  for (let c = 0; c < w; c++) {
    const t = -halfMm + (c + 0.5) * step;
    for (let r = 0; r < h; r++) values[c + r * w] = sampleMm(v, p.x + p.nx * t, p.y + p.ny * t, (h - 1 - r + 0.5) * sz);
  }
  return { w, h, values, mmW: w * step, mmH: h * sz };
}
