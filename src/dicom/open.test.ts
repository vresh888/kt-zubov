import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { openFiles } from './open';
import { makeDicom, TS } from './testing/makeDicom';

const slice = (z: number, extra: object = {}) =>
  makeDicom({ rows: 4, cols: 4, pixels: new Array(16).fill(z), modality: 'CT', seriesUid: '1.1', patientId: 'P1', patientName: 'Morozova^Anna', position: [0, 0, z], orientation: [1, 0, 0, 0, 1, 0], ...extra });
const blob = (b: Uint8Array) => new Blob([b]);

describe('openFiles', () => {
  it('архив: КТ из 25 слоёв, прицельный и лишние файлы', async () => {
    const files: Record<string, Uint8Array> = {
      'VIEWER/viewer.exe': new Uint8Array([77, 90, 1, 2, 3]),
      'readme.txt': new TextEncoder().encode('hello'),
      DICOMDIR: makeDicom({ rows: 1, cols: 1, pixels: [], noPixels: true }),
      'IO/0001': makeDicom({ rows: 3, cols: 2, pixels: [1, 2, 3, 4, 5, 6], modality: 'IO', seriesUid: '2.1', patientId: 'P1', patientName: 'Morozova^Anna', studyDate: '20261214', imagerSpacing: [0.02, 0.02] }),
    };
    for (let z = 0; z < 25; z++) files[`CT/IMG${String(24 - z).padStart(4, '0')}`] = slice(z);
    const progress: number[] = [];
    const r = await openFiles([{ name: 'kt.zip', blob: blob(zipSync(files)) }], (p) => progress.push(p.images));
    expect(r.failed).toEqual([]);
    expect(r.patients).toHaveLength(1);
    const p = r.patients[0]!;
    expect(p.name).toBe('Morozova Anna');
    expect(p.series.map((s) => [s.kind, s.images.length])).toEqual([['pa', 1], ['ct', 25]]);
    expect(progress.at(-1)).toBe(26);
  });

  it('отдельные файлы DICOM без архива', async () => {
    const r = await openFiles([{ name: 'a.dcm', blob: blob(makeDicom({ rows: 1, cols: 1, pixels: [5], modality: 'PX' })) }]);
    expect(r.patients[0]!.series[0]!.kind).toBe('opg');
  });

  it('JPEG 2000 — в списке «не удалось открыть» с причиной, остальное открыто', async () => {
    const files = {
      'a.dcm': makeDicom({ rows: 2, cols: 2, pixels: [1, 2, 3, 4], transferSyntax: TS.jpeg2000 }),
      'b.dcm': makeDicom({ rows: 1, cols: 1, pixels: [5], modality: 'IO' }),
    };
    const r = await openFiles([{ name: 'x.zip', blob: blob(zipSync(files)) }]);
    expect(r.failed).toEqual([{ fileName: 'a.dcm', reason: 'такой формат сжатия пока не поддерживается' }]);
    expect(r.patients).toHaveLength(1);
  });

  it('пустой архив и не-DICOM — пациентов нет, без падения', async () => {
    expect((await openFiles([{ name: 'e.zip', blob: blob(zipSync({})) }])).patients).toEqual([]);
    expect((await openFiles([{ name: 'photo.jpg', blob: blob(new Uint8Array([1, 2, 3])) }])).patients).toEqual([]);
  });
});
