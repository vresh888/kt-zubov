import { describe, expect, it } from 'vitest';
import { archLength, archPoints, crossSection, fitArch, panorama } from './arch';
import type { Volume } from '../dicom/volume';

// 120×120×10 вокселей по 0,5 мм; яркая дуга y = 10 + 0.02·(x−30)² (мм) и яркий «позвоночник» в (30; 52)
const curve = (x: number) => 10 + 0.02 * (x - 30) ** 2;
function archVolume(): Volume {
  const nx = 120, ny = 120, nz = 10, s = 0.5, data = new Int16Array(nx * ny * nz).fill(-1000);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const xm = (x + 0.5) * s, ym = (y + 0.5) * s;
    const onArch = xm > 8 && xm < 52 && Math.abs(ym - curve(xm)) < 1;
    const spine = (xm - 30) ** 2 + (ym - 52) ** 2 < 9;
    if (onArch || spine) data[x + y * nx + z * nx * ny] = 1500;
  }
  return { nx, ny, nz, spacing: [s, s, s], data, lo: -1000, hi: 1500 };
}

describe('панорама', () => {
  const v = archVolume();
  const arch = fitArch(v);

  it('дуга находится по зубам, «позвоночник» не мешает', () => {
    for (const x of [12, 20, 30, 40, 48]) expect(Math.abs(arch.a + arch.b * x + arch.c * x * x - curve(x))).toBeLessThan(1);
    expect(arch.x0).toBeLessThan(11);
    expect(arch.x1).toBeGreaterThan(49);
  });

  it('точки дуги: шаг по длине, нормаль наружу (к губам — вниз по y у вершины)', () => {
    const pts = archPoints(arch, 0.5);
    const mid = pts.reduce((b, p) => (Math.abs(p.x - 30) < Math.abs(b.x - 30) ? p : b));
    expect(mid.ny).toBeLessThan(-0.95);
    expect(Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y)).toBeCloseTo(0.5, 1);
  });

  it('ширина панорамы ≈ длина дуги / шаг, высота — все слои', () => {
    const p = panorama(v, arch, 2);
    expect(p.h).toBe(10);
    expect(Math.abs(p.w - archLength(arch) / 0.5)).toBeLessThanOrEqual(2);
    // середина панорамы — на яркой дуге
    expect(p.values[Math.floor(p.w / 2) + 5 * p.w]).toBeGreaterThan(0);
  });

  it('поперечный срез через дугу: самое яркое — посередине', () => {
    const c = crossSection(v, arch, archLength(arch) / 2, 6);
    const row = Array.from(c.values.subarray(5 * c.w, 6 * c.w));
    const iMax = row.indexOf(Math.max(...row));
    expect(Math.abs(iMax - (c.w - 1) / 2)).toBeLessThanOrEqual(2);
    expect(c.mmW).toBeCloseTo(12, 0);
  });
});
