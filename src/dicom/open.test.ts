import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { openFiles, shrinkCtSlice } from './open';
import { parseDicom } from './parse';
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

describe('openFiles: настоящие архивы', () => {
  it('установщик .exe со своим zip внутри — не путает, ложных ошибок нет', async () => {
    // внутри «установщика» лежит другой zip без сжатия: при чтении подряд его куски принимались за файлы
    const inner = zipSync({ 'a.bin': new Uint8Array(5000).fill(7), 'b.bin': new Uint8Array(3000).fill(9) }, { level: 0 });
    const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = { 'Пациент/Viewer_Installation.exe': [inner, { level: 0 }] };
    for (let z = 0; z < 25; z++) files[`Пациент/IMGDATA/I${String(z).padStart(4, '0')}.dcm`] = slice(z);
    const progress: number[] = [];
    const zip = zipSync(files);
    const r = await openFiles([{ name: 'kt.zip', blob: blob(zip) }], (p) => progress.push(p.bytesRead));
    expect(r.failed).toEqual([]);
    expect(r.patients[0]!.series[0]!.images).toHaveLength(25);
    expect(r.patients[0]!.series[0]!.images[0]!.fileName).toMatch(/^Пациент\/IMGDATA\//);
    expect(progress.at(-1)).toBe(zip.length); // строка прогресса дошла до конца
  });

  it('архив без оглавления (обрезан) — читается подряд', async () => {
    const files: Record<string, Uint8Array> = {};
    for (let z = 0; z < 25; z++) files[`CT/I${z}.dcm`] = slice(z);
    const whole = zipSync(files);
    const cut = whole.subarray(0, whole.length - 30); // без конца оглавления
    const r = await openFiles([{ name: 'kt.zip', blob: blob(cut) }]);
    expect(r.patients[0]!.series[0]!.images.length).toBeGreaterThanOrEqual(24);
  });
});

describe('shrinkCtSlice', () => {
  it('большой слой КТ — вдвое меньше, размер точки вдвое больше', () => {
    const cols = 1026, rows = 512, px = new Int16Array(rows * cols);
    for (let i = 0; i < px.length; i++) px[i] = i % 2 ? 10 : 20; // соседние по ширине 20 и 10 → 15
    const im = parseDicom(makeDicom({ rows: 1, cols: 1, pixels: [0], modality: 'CT' }), 'x');
    const out = shrinkCtSlice({ ...im, rows, cols, pixels: px, pixelSpacing: [0.2, 0.2] });
    expect([out.rows, out.cols]).toEqual([256, 513]);
    expect(out.pixelSpacing).toEqual([0.4, 0.4]);
    expect(out.pixels).toBeInstanceOf(Int16Array);
    expect(out.pixels[0]).toBe(15);
  });

  it('маленький слой и рентген — без изменений', () => {
    const im = parseDicom(makeDicom({ rows: 1, cols: 1, pixels: [0], modality: 'PX' }), 'x');
    const big = { ...im, rows: 1000, cols: 1000, pixels: new Uint16Array(1e6) };
    expect(shrinkCtSlice(big)).toBe(big);
    const small = { ...im, modality: 'CT', rows: 512, cols: 512, pixels: new Uint16Array(512 * 512) };
    expect(shrinkCtSlice(small)).toBe(small);
  });
});
