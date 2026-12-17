import { describe, expect, it } from 'vitest';
import { prepare3d } from './volume3d';
import type { Volume } from '../dicom/volume';

const vol = (nx: number, ny: number, nz: number, f: (x: number, y: number, z: number) => number, spacing: [number, number, number] = [0.2, 0.2, 0.2]): Volume => {
  const data = new Int16Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) data[x + y * nx + z * nx * ny] = f(x, y, z);
  return { nx, ny, nz, spacing, data, lo: 0, hi: 1000 };
};

describe('объём для 3D', () => {
  it('маленький объём не уменьшается; фон → 0, самое плотное → 255', () => {
    const p = prepare3d(vol(4, 4, 4, (x) => x * 250), 192, 0);
    expect([p.nx, p.ny, p.nz]).toEqual([4, 4, 4]);
    expect([p.data[0], p.data[3]]).toEqual([0, 255]);
  });

  it('длинная сторона уменьшается до предела, пропорции коробки — по миллиметрам', () => {
    const p = prepare3d(vol(40, 20, 10, (x) => x * 25, [0.2, 0.2, 0.4]), 20, 0);
    expect([p.nx, p.ny, p.nz]).toEqual([20, 10, 5]);
    expect(p.box).toEqual([1, 0.5, 0.5]);
    expect(p.data[0]).toBeLessThan(p.data[19]!);
  });

  it('сглаживание убирает одиночную точку-шум', () => {
    const p = prepare3d(vol(5, 5, 5, (x, y, z) => ((x === 2 && y === 2 && z === 2) || z === 4 ? 1000 : 0)), 192, 1);
    expect(p.data[2 + 2 * 5 + 2 * 25]).toBeLessThan(128);
  });
});
