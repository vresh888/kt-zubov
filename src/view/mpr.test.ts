import { describe, expect, it } from 'vitest';
import { axialPlane, coronal, sagittal } from './mpr';
import { halveVolume } from '../dicom/volume';
import type { Volume } from '../dicom/volume';

// значение вокселя = x + 10y + 100z
export function testVolume(nx = 4, ny = 3, nz = 2, spacing: [number, number, number] = [0.5, 0.25, 1]): Volume {
  const data = new Int16Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) data[x + y * nx + z * nx * ny] = x + 10 * y + 100 * z;
  return { nx, ny, nz, spacing, data, lo: 0, hi: 1 };
}

describe('срезы', () => {
  it('сверху: слой z как есть', () => {
    const p = axialPlane(testVolume(), 1);
    expect([p.w, p.h, p.mmW, p.mmH]).toEqual([4, 3, 2, 0.75]);
    expect(Array.from(p.values.subarray(0, 4))).toEqual([100, 101, 102, 103]);
  });

  it('спереди: строка y, верх картинки — верх пациента', () => {
    const p = coronal(testVolume(), 2);
    expect([p.w, p.h, p.mmW, p.mmH]).toEqual([4, 2, 2, 2]);
    expect(Array.from(p.values)).toEqual([120, 121, 122, 123, 20, 21, 22, 23]);
  });

  it('сбоку: столбец x, по горизонтали спереди назад', () => {
    const p = sagittal(testVolume(), 3);
    expect([p.w, p.h, p.mmW, p.mmH]).toEqual([3, 2, 0.75, 2]);
    expect(Array.from(p.values)).toEqual([103, 113, 123, 3, 13, 23]);
  });

  it('большой объём уменьшается вдвое по каждой оси, шаг вдвое больше', () => {
    const v = halveVolume(testVolume(4, 4, 2, [0.2, 0.2, 0.3]));
    expect([v.nx, v.ny, v.nz]).toEqual([2, 2, 1]);
    expect(v.spacing).toEqual([0.4, 0.4, 0.6]);
    // среднее 8 вокселей (x 0–1, y 0–1, z 0–1) = 0.5 + 5 + 50
    expect(v.data[0]).toBe(56);
  });
});
