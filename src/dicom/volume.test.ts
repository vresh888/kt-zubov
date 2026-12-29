import { describe, expect, it } from 'vitest';
import { buildVolume } from './volume';
import type { Series } from './group';
import type { DicomImage } from './types';

const img = (o: Partial<DicomImage>): DicomImage => ({
  fileName: 'f', patientId: 'P', patientName: 'X', birthDate: '', studyDate: '', seriesUid: 's', modality: 'CT',
  rows: 2, cols: 3, frames: 1, instance: 0, slope: 1, intercept: 0, monochrome1: false, signed: true,
  pixels: new Int16Array(6), pixelSpacing: [0.25, 0.2], orientation: [1, 0, 0, 0, 1, 0], ...o,
});
const series = (images: DicomImage[]): Series => ({ uid: 's', kind: 'ct', modality: 'CT', studyDate: '', images });

describe('buildVolume', () => {
  it('перемешанные слои — по положению снизу вверх, шаг — медиана', () => {
    const zs = [3, 0, 2, 1, 4];
    const imgs = zs.map((z, k) => img({ position: [0, 0, z * 0.3], instance: 10 - k, pixels: new Int16Array(6).fill(z * 100) }));
    imgs.push(img({ position: [0, 0, 9], rows: 5, cols: 5, pixels: new Int16Array(25) })); // обзорный снимок другого размера
    const v = buildVolume(series(imgs));
    expect([v.nx, v.ny, v.nz]).toEqual([3, 2, 5]);
    expect(v.spacing[0]).toBeCloseTo(0.2);
    expect(v.spacing[1]).toBeCloseTo(0.25);
    expect(v.spacing[2]).toBeCloseTo(0.3);
    expect(Array.from({ length: 5 }, (_, z) => v.data[z * 6])).toEqual([0, 100, 200, 300, 400]);
  });

  it('нормаль вниз (ноги→голова наоборот) — всё равно снизу вверх', () => {
    const imgs = [0, 1, 2].map((z) => img({ orientation: [1, 0, 0, 0, -1, 0], position: [0, 0, z], pixels: new Int16Array(6).fill(z) }));
    const v = buildVolume(series(imgs.reverse()));
    expect(Array.from({ length: 3 }, (_, z) => v.data[z * 6])).toEqual([0, 1, 2]);
  });

  it('без положения — по номеру и толщине слоя', () => {
    const imgs = [2, 0, 1].map((i) => img({ instance: i, sliceGap: 0.4, pixels: new Int16Array(6).fill(i) }));
    const v = buildVolume(series(imgs.map((i) => ({ ...i, position: undefined }))));
    expect(Array.from({ length: 3 }, (_, z) => v.data[z * 6])).toEqual([0, 1, 2]);
    expect(v.spacing[2]).toBeCloseTo(0.4);
  });

  it('многокадровый файл: кадры по их положениям', () => {
    const px = new Int16Array(18);
    for (let f = 0; f < 3; f++) px.fill(f, f * 6, f * 6 + 6);
    const v = buildVolume(series([img({ frames: 3, pixels: px, framePositions: [[0, 0, 1], [0, 0, 0], [0, 0, 0.5]] })]));
    expect(v.nz).toBe(3);
    expect(Array.from({ length: 3 }, (_, z) => v.data[z * 6])).toEqual([1, 2, 0]);
    expect(v.spacing[2]).toBeCloseTo(0.5);
  });

  it('применяет наклон и сдвиг, окно по умолчанию по процентилям', () => {
    const v = buildVolume(series([0, 1].map((z) => img({ position: [0, 0, z], slope: 2, intercept: -1000, signed: false, pixels: new Uint16Array([0, 500, 1000, 1500, 2000, 2500]) }))));
    expect(Array.from(v.data.subarray(0, 6))).toEqual([-1000, 0, 1000, 2000, 3000, 4000]);
    expect(v.lo).toBe(-1000);
    expect(v.hi).toBe(4000);
  });
});

describe('buildVolume: большой объём', () => {
  it('больше предела, слой до 512×512 — вдвое меньше только слоёв', () => {
    const imgs = [0, 1, 2, 3].map((z) => img({ rows: 2, cols: 4, position: [0, 0, z], pixels: new Int16Array(8).fill(z * 10) }));
    const v = buildVolume(series(imgs), 16);
    expect([v.nx, v.ny, v.nz]).toEqual([4, 2, 2]);
    expect(v.spacing.map((s) => +s.toFixed(3))).toEqual([0.2, 0.25, 2]);
    expect(Array.from({ length: 2 }, (_, z) => v.data[z * 8])).toEqual([5, 25]);
  });

  it('больше предела, слой больше 512×512 — вдвое по всем сторонам', () => {
    const cols = 512 * 512 + 2, n = 2 * cols;
    const imgs = [0, 1, 2, 3].map((z) => img({ rows: 2, cols, position: [0, 0, z], pixels: new Int16Array(n).fill(z * 10) }));
    const v = buildVolume(series(imgs), n);
    expect([v.nx, v.ny, v.nz]).toEqual([cols / 2, 1, 2]);
    expect(v.spacing.map((s) => +s.toFixed(3))).toEqual([0.4, 0.5, 2]);
    expect([v.data[0], v.data[cols / 2]]).toEqual([5, 25]);
  });
});
