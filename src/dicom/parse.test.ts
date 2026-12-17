import { describe, expect, it } from 'vitest';
import { parseDicom } from './parse';
import { DicomError } from './types';
import { iso88595, makeDicom, TS } from './testing/makeDicom';

const px = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
const reason = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as DicomError).reason; } return 'ok'; };

describe('parseDicom', () => {
  it('читает сведения о снимке и 16-битные пиксели со знаком', () => {
    const pixels = px(12, (i) => i * 100 - 500);
    const f = makeDicom({ rows: 3, cols: 4, pixels, signed: true, patientName: 'Ivanova^Anna^P', patientId: 'P7', studyDate: '20261212', modality: 'CT', seriesUid: '9.9', pixelSpacing: [0.2, 0.25], position: [1, 2, 3], orientation: [1, 0, 0, 0, 1, 0], instance: 5, sliceThickness: 0.2, slope: 1, intercept: -1000 });
    const d = parseDicom(f, 'a.dcm');
    expect(d).toMatchObject({ fileName: 'a.dcm', patientName: 'Ivanova Anna P', patientId: 'P7', studyDate: '20261212', modality: 'CT', seriesUid: '9.9', rows: 3, cols: 4, frames: 1, pixelSpacing: [0.2, 0.25], position: [1, 2, 3], orientation: [1, 0, 0, 0, 1, 0], instance: 5, sliceGap: 0.2, slope: 1, intercept: -1000, signed: true, monochrome1: false });
    expect(d.pixels).toBeInstanceOf(Int16Array);
    expect(Array.from(d.pixels)).toEqual(pixels);
  });

  it('16 бит без знака остаются без знака', () => {
    const d = parseDicom(makeDicom({ rows: 2, cols: 2, pixels: [0, 40000, 65535, 7] }), 'b');
    expect(d.pixels).toBeInstanceOf(Uint16Array);
    expect(Array.from(d.pixels)).toEqual([0, 40000, 65535, 7]);
  });

  it('8-битные пиксели', () => {
    const d = parseDicom(makeDicom({ rows: 1, cols: 3, bits: 8, pixels: [0, 128, 255] }), 'c');
    expect(Array.from(d.pixels)).toEqual([0, 128, 255]);
  });

  it('файл без явных типов полей (implicit VR)', () => {
    const d = parseDicom(makeDicom({ rows: 2, cols: 2, pixels: [1, 2, 3, 4], transferSyntax: TS.implicit, modality: 'IO' }), 'd');
    expect(d.modality).toBe('IO');
    expect(Array.from(d.pixels)).toEqual([1, 2, 3, 4]);
  });

  it('сжатие RLE, несколько кадров', () => {
    const pixels = px(2 * 8 * 8, (i) => (i < 40 ? 1000 : (i * 37) % 4096));
    const d = parseDicom(makeDicom({ rows: 8, cols: 8, frames: 2, pixels, transferSyntax: TS.rle }), 'e');
    expect(d.frames).toBe(2);
    expect(Array.from(d.pixels)).toEqual(pixels);
  });

  it('многокадровый файл: положение каждого кадра', () => {
    const d = parseDicom(makeDicom({ rows: 1, cols: 1, frames: 3, pixels: [1, 2, 3], framePositions: [[0, 0, 0], [0, 0, 0.5], [0, 0, 1]] }), 'f');
    expect(d.frames).toBe(3);
    expect(d.pixels.length).toBe(3);
    expect(d.framePositions).toEqual([[0, 0, 0], [0, 0, 0.5], [0, 0, 1]]);
  });

  it('у рентгена размер пикселя бывает только в ImagerPixelSpacing', () => {
    const d = parseDicom(makeDicom({ rows: 1, cols: 1, pixels: [1], imagerSpacing: [0.02, 0.02], modality: 'IO' }), 'g');
    expect(d.pixelSpacing).toEqual([0.02, 0.02]);
  });

  it('негатив MONOCHROME1 отмечается', () => {
    expect(parseDicom(makeDicom({ rows: 1, cols: 1, pixels: [1], monochrome1: true }), 'h').monochrome1).toBe(true);
  });

  it('русское имя в кодировке ISO_IR 144 и UTF-8', () => {
    const a = parseDicom(makeDicom({ rows: 1, cols: 1, pixels: [1], charset: 'ISO_IR 144', patientNameBytes: iso88595('Морозова^Анна^Петровна') }), 'i');
    expect(a.patientName).toBe('Морозова Анна Петровна');
    const b = parseDicom(makeDicom({ rows: 1, cols: 1, pixels: [1], charset: 'ISO_IR 192', patientNameBytes: new TextEncoder().encode('Ким^Лев') }), 'j');
    expect(b.patientName).toBe('Ким Лев');
  });

  it('русское имя без указанной кодировки в Windows-1251 читается', () => {
    const cp1251 = Uint8Array.from('Ким^Лев', (ch) => { const c = ch.charCodeAt(0); return c < 0x80 ? c : c - 0x410 + 0xc0; });
    expect(parseDicom(makeDicom({ rows: 1, cols: 1, pixels: [1], patientNameBytes: cp1251 }), 'k').patientName).toBe('Ким Лев');
  });

  it('не DICOM, нет пикселей, JPEG 2000, цвет — понятные причины', () => {
    expect(reason(() => parseDicom(new TextEncoder().encode('hello, this is not dicom at all'), 'x'))).toBe('not-dicom');
    expect(reason(() => parseDicom(makeDicom({ rows: 1, cols: 1, pixels: [], noPixels: true }), 'x'))).toBe('no-pixels');
    expect(reason(() => parseDicom(makeDicom({ rows: 2, cols: 2, pixels: [1, 2, 3, 4], transferSyntax: TS.jpeg2000 }), 'x'))).toBe('unsupported-compression');
    expect(reason(() => parseDicom(makeDicom({ rows: 1, cols: 1, pixels: [1], samplesPerPixel: 3 }), 'x'))).toBe('unsupported-color');
  });
});
