import type { DicomImage } from '../dicom/types';
import type { Volume } from '../dicom/volume';

/** Значения → серые пиксели RGBA по окну [lo, hi]; invert — для негатива. */
export function windowGray(values: ArrayLike<number>, lo: number, hi: number, invert = false): Uint8ClampedArray {
  const out = new Uint8ClampedArray(values.length * 4);
  const k = 255 / Math.max(1e-6, hi - lo);
  for (let i = 0; i < values.length; i++) {
    let g = (values[i]! - lo) * k;
    if (invert) g = 255 - g;
    out[4 * i] = out[4 * i + 1] = out[4 * i + 2] = g;
    out[4 * i + 3] = 255;
  }
  return out;
}

/** Окно по умолчанию: 1-й и 99,5-й процентили (по выборке, чтобы было быстро). */
export function autoWindow(values: ArrayLike<number>, a = 0.01, b = 0.995): [number, number] {
  const step = Math.max(1, Math.floor(values.length / 100000));
  const s: number[] = [];
  for (let i = 0; i < values.length; i += step) s.push(values[i]!);
  s.sort((x, y) => x - y);
  if (!s.length) return [0, 1];
  return [s[Math.floor(a * (s.length - 1))]!, s[Math.ceil(b * (s.length - 1))]!];
}

/** Слой КТ снизу вверх: z от 0 до nz−1. */
export const axial = (v: Volume, z: number) => v.data.subarray(z * v.nx * v.ny, (z + 1) * v.nx * v.ny);

/** Рентген: значения с наклоном/сдвигом и окно по умолчанию; негатив (MONOCHROME1) переворачивается при показе. */
export function xrayValues(img: DicomImage): { values: Float32Array; lo: number; hi: number } {
  const n = img.rows * img.cols, values = new Float32Array(n);
  for (let i = 0; i < n; i++) values[i] = img.pixels[i]! * img.slope + img.intercept;
  const [lo, hi] = autoWindow(values);
  return { values, lo, hi };
}

/** Яркость и контраст (−50…+50, 0 — как есть) сдвигают и сужают окно. */
export function adjustWindow(lo: number, hi: number, brightness: number, contrast: number): [number, number] {
  const c = (lo + hi) / 2, w = (hi - lo) / Math.pow(2, contrast / 25);
  const shift = -(brightness / 100) * (hi - lo);
  return [c + shift - w / 2, c + shift + w / 2];
}
