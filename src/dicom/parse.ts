import * as dicomParser from 'dicom-parser';
import type { DataSet, Element } from 'dicom-parser';
import { DicomError, type DicomImage } from './types';
import { decodeRleFrame } from './rle';

const UNCOMPRESSED = new Set(['1.2.840.10008.1.2', '1.2.840.10008.1.2.1']);
const RLE = '1.2.840.10008.1.2.5';

/** Разбирает один файл DICOM. Бросает DicomError, если файл не снимок или формат не поддерживается. */
export function parseDicom(bytes: Uint8Array, fileName: string): DicomImage {
  if (bytes.length < 132 || String.fromCharCode(...bytes.subarray(128, 132)) !== 'DICM') throw new DicomError('not-dicom');
  let ds: DataSet;
  try {
    ds = dicomParser.parseDicom(bytes);
  } catch (e) {
    throw new DicomError('not-dicom', String(e));
  }
  const pixelEl = ds.elements['x7fe00010'];
  if (!pixelEl) throw new DicomError('no-pixels');
  const ts = (ds.string('x00020010') ?? '').replace(/\0/g, '').trim();
  if (!UNCOMPRESSED.has(ts) && ts !== RLE) throw new DicomError('unsupported-compression', ts);
  if ((ds.uint16('x00280002') ?? 1) !== 1) throw new DicomError('unsupported-color');

  const rows = ds.uint16('x00280010') ?? 0, cols = ds.uint16('x00280011') ?? 0;
  const frames = Math.max(1, ds.intString('x00280008') ?? 1);
  const bits = ds.uint16('x00280100') ?? 16;
  const signed = ds.uint16('x00280103') === 1;
  const n = rows * cols;
  if (!n) throw new DicomError('no-pixels');

  // пиксели: копия в свой буфер (в файле они могут лежать с нечётного адреса)
  let values: Uint16Array;
  if (ts === RLE) {
    const frags = pixelEl.fragments ?? [];
    values = new Uint16Array(n * frames);
    for (let f = 0; f < frames; f++) {
      const data = frags.length === frames
        ? dicomParser.readEncapsulatedPixelDataFromFragments(ds, pixelEl, f, 1)
        : dicomParser.readEncapsulatedPixelDataFromFragments(ds, pixelEl, 0, frags.length);
      values.set(decodeRleFrame(new Uint8Array(data), n, bits / 8), f * n);
    }
  } else {
    const src = bytes.subarray(pixelEl.dataOffset, pixelEl.dataOffset + Math.min(pixelEl.length, n * frames * (bits / 8)));
    if (bits === 8) values = Uint16Array.from(src);
    else {
      values = new Uint16Array(n * frames);
      const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
      for (let i = 0; i < values.length && 2 * i + 1 < src.length; i++) values[i] = dv.getUint16(2 * i, true);
    }
  }
  const pixels = signed && bits === 16 ? new Int16Array(values.buffer) : values;

  const decode = textDecoder(ds.string('x00080005'));
  const spacing = nums(ds, 'x00280030', 2) ?? nums(ds, 'x00181164', 2);
  const img: DicomImage = {
    fileName,
    patientId: text(ds, 'x00100020', decode),
    patientName: text(ds, 'x00100010', decode).split('^').map((s) => s.trim()).filter(Boolean).join(' '),
    birthDate: text(ds, 'x00100030', decode),
    studyDate: text(ds, 'x00080020', decode),
    seriesUid: text(ds, 'x0020000e', decode) || fileName,
    modality: text(ds, 'x00080060', decode).toUpperCase(),
    rows, cols, frames,
    instance: ds.intString('x00200013') ?? 0,
    slope: ds.floatString('x00281053') ?? 1,
    intercept: ds.floatString('x00281052') ?? 0,
    monochrome1: text(ds, 'x00280004', decode).toUpperCase() === 'MONOCHROME1',
    signed,
    pixels,
  };
  if (spacing) img.pixelSpacing = spacing as [number, number];
  const pos = nums(ds, 'x00200032', 3);
  if (pos) img.position = pos as [number, number, number];
  const ori = nums(ds, 'x00200037', 6);
  if (ori) img.orientation = ori;
  const gap = ds.floatString('x00180088') ?? ds.floatString('x00180050');
  if (gap) img.sliceGap = Math.abs(gap);
  const fp = framePositions(ds, frames);
  if (fp) img.framePositions = fp;
  return img;
}

function nums(ds: DataSet, tag: string, count: number): number[] | undefined {
  if (!ds.elements[tag]) return undefined;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const v = ds.floatString(tag, i);
    if (v === undefined || !Number.isFinite(v)) return undefined;
    out.push(v);
  }
  return out;
}

/** Положение каждого кадра многокадрового файла (Per-frame Functional Groups → Plane Position). */
function framePositions(ds: DataSet, frames: number): [number, number, number][] | undefined {
  const items = ds.elements['x52009230']?.items;
  if (!items || items.length !== frames) return undefined;
  const out: [number, number, number][] = [];
  for (const it of items) {
    const pp = it.dataSet?.elements['x00209113']?.items?.[0]?.dataSet;
    const p = pp && nums(pp, 'x00200032', 3);
    if (!p) return undefined;
    out.push(p as [number, number, number]);
  }
  return out;
}

type Decode = (b: Uint8Array) => string;

/** Кодировка текста по полю SpecificCharacterSet; без него — UTF-8, а если не похоже на UTF-8, Windows-1251. */
function textDecoder(charset: string | undefined): Decode {
  const cs = (charset ?? '').split('\\').map((s) => s.trim().toUpperCase()).filter(Boolean).pop() ?? '';
  const label = cs === 'ISO_IR 192' ? 'utf-8' : cs === 'ISO_IR 144' ? 'iso-8859-5' : cs === 'ISO_IR 100' ? 'windows-1252' : '';
  if (label) { const d = new TextDecoder(label); return (b) => d.decode(b); }
  const utf8 = new TextDecoder('utf-8', { fatal: true }), cp1251 = new TextDecoder('windows-1251');
  return (b) => { try { return utf8.decode(b); } catch { return cp1251.decode(b); } };
}

function text(ds: DataSet, tag: string, decode: Decode): string {
  const el: Element | undefined = ds.elements[tag];
  if (!el || !el.length) return '';
  return decode(ds.byteArray.subarray(el.dataOffset, el.dataOffset + el.length)).replace(/[\0\s]+$/, '').trim();
}
