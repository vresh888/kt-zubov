// Пишет вымышленный файл DICOM. Нужен тестам и вымышленному примеру: настоящих снимков в разработке нет.

export const TS = {
  implicit: '1.2.840.10008.1.2',
  explicit: '1.2.840.10008.1.2.1',
  rle: '1.2.840.10008.1.2.5',
  jpeg2000: '1.2.840.10008.1.2.4.90',
  jpegLossless: '1.2.840.10008.1.2.4.70',
};

export interface MakeDicomOptions {
  rows: number;
  cols: number;
  pixels: ArrayLike<number>; // rows × cols × frames
  frames?: number;
  bits?: 8 | 16;
  signed?: boolean;
  patientName?: string;
  patientNameBytes?: Uint8Array; // имя в заданной кодировке (вместе с charset)
  charset?: string;
  patientId?: string;
  birthDate?: string;
  studyDate?: string;
  seriesUid?: string;
  modality?: string;
  pixelSpacing?: [number, number];
  imagerSpacing?: [number, number];
  position?: [number, number, number];
  orientation?: number[];
  framePositions?: [number, number, number][]; // многокадровый файл: положение каждого кадра
  instance?: number;
  sliceThickness?: number;
  spacingBetween?: number;
  slope?: number;
  intercept?: number;
  monochrome1?: boolean;
  samplesPerPixel?: number;
  transferSyntax?: string;
  noPixels?: boolean;
}

type El = { tag: number; vr: string; value: Uint8Array; undefinedLength?: boolean };

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const pad = (b: Uint8Array, padByte: number) => (b.length % 2 ? concat([b, Uint8Array.of(padByte)]) : b);
const str = (tag: number, vr: string, s: string) => ({ tag, vr, value: pad(ascii(s), vr === 'UI' ? 0 : 0x20) });
const raw = (tag: number, vr: string, b: Uint8Array) => ({ tag, vr, value: pad(b, 0x20) });
const nums = (tag: number, vr: string, v: number[]) => str(tag, vr, v.map((x) => String(x)).join('\\'));
const us = (tag: number, v: number) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); return { tag, vr: 'US', value: b }; };
const u32 = (v: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return b; };
const tagBytes = (tag: number) => { const b = new Uint8Array(4); const d = new DataView(b.buffer); d.setUint16(0, tag >>> 16, true); d.setUint16(2, tag & 0xffff, true); return b; };
const LONG_VR = new Set(['OB', 'OW', 'SQ', 'UN', 'UT']);

function encode(els: El[], implicit: boolean): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const e of [...els].sort((a, b) => a.tag - b.tag)) {
    parts.push(tagBytes(e.tag));
    const len = e.undefinedLength ? 0xffffffff : e.value.length;
    if (implicit) parts.push(u32(len));
    else if (LONG_VR.has(e.vr)) parts.push(ascii(e.vr), new Uint8Array(2), u32(len));
    else { const l = new Uint8Array(2); new DataView(l.buffer).setUint16(0, len, true); parts.push(ascii(e.vr), l); }
    parts.push(e.value);
  }
  return concat(parts);
}

const item = (body: Uint8Array) => concat([tagBytes(0xfffee000), u32(body.length), body]);
const seq = (tag: number, items: Uint8Array[], _implicit: boolean): El => ({ tag, vr: 'SQ', value: concat(items.map(item)) });

/** PackBits по байтам: повторы от 3 подряд — сжатым кусочком, остальное как есть. */
export function packBits(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < src.length) {
    let run = 1;
    while (i + run < src.length && run < 128 && src[i + run] === src[i]) run++;
    if (run >= 3) { out.push(257 - run, src[i]!); i += run; continue; }
    const start = i;
    while (i < src.length && i - start < 128) {
      if (i + 2 < src.length && src[i] === src[i + 1] && src[i] === src[i + 2]) break;
      i++;
    }
    out.push(i - start - 1, ...src.subarray(start, i));
  }
  return Uint8Array.from(out);
}

function rleFrame(bytesPerPixel: number, values: ArrayLike<number>, start: number, n: number): Uint8Array {
  const segs: Uint8Array[] = [];
  for (let b = bytesPerPixel - 1; b >= 0; b--) { // старший байт — первый сегмент
    const plane = new Uint8Array(n);
    for (let i = 0; i < n; i++) plane[i] = (values[start + i]! >> (8 * b)) & 0xff;
    segs.push(pad(packBits(plane), 0));
  }
  const header = new Uint8Array(64);
  const hv = new DataView(header.buffer);
  hv.setUint32(0, segs.length, true);
  let off = 64;
  segs.forEach((s, k) => { hv.setUint32(4 + 4 * k, off, true); off += s.length; });
  return concat([header, ...segs]);
}

export function makeDicom(o: MakeDicomOptions): Uint8Array {
  const ts = o.transferSyntax ?? TS.explicit;
  const implicit = ts === TS.implicit;
  const frames = o.frames ?? 1, bits = o.bits ?? 16, n = o.rows * o.cols;
  const els: El[] = [
    str(0x00080060, 'CS', o.modality ?? 'CT'),
    str(0x00080020, 'DA', o.studyDate ?? '20261212'),
    str(0x00100020, 'LO', o.patientId ?? 'ID-1'),
    str(0x00100030, 'DA', o.birthDate ?? '19800101'),
    str(0x0020000e, 'UI', o.seriesUid ?? '1.2.3.4'),
    nums(0x00200013, 'IS', [o.instance ?? 1]),
    us(0x00280002, o.samplesPerPixel ?? 1),
    str(0x00280004, 'CS', o.monochrome1 ? 'MONOCHROME1' : 'MONOCHROME2'),
    us(0x00280010, o.rows),
    us(0x00280011, o.cols),
    us(0x00280100, bits),
    us(0x00280101, bits),
    us(0x00280102, bits - 1),
    us(0x00280103, o.signed ? 1 : 0),
  ];
  if (o.charset) els.push(str(0x00080005, 'CS', o.charset));
  if (o.patientNameBytes) els.push(raw(0x00100010, 'PN', o.patientNameBytes));
  else els.push(str(0x00100010, 'PN', o.patientName ?? 'Test^Patient'));
  if (frames > 1) els.push(nums(0x00280008, 'IS', [frames]));
  if (o.pixelSpacing) els.push(nums(0x00280030, 'DS', o.pixelSpacing));
  if (o.imagerSpacing) els.push(nums(0x00181164, 'DS', o.imagerSpacing));
  if (o.position) els.push(nums(0x00200032, 'DS', o.position));
  if (o.orientation) els.push(nums(0x00200037, 'DS', o.orientation));
  if (o.sliceThickness !== undefined) els.push(nums(0x00180050, 'DS', [o.sliceThickness]));
  if (o.spacingBetween !== undefined) els.push(nums(0x00180088, 'DS', [o.spacingBetween]));
  if (o.slope !== undefined) els.push(nums(0x00281053, 'DS', [o.slope]));
  if (o.intercept !== undefined) els.push(nums(0x00281052, 'DS', [o.intercept]));
  if (o.framePositions) {
    const items = o.framePositions.map((p) => encode([seq(0x00209113, [encode([nums(0x00200032, 'DS', p)], implicit)], implicit)], implicit));
    els.push(seq(0x52009230, items, implicit));
  }

  if (!o.noPixels) {
    const bpp = bits / 8;
    if (ts === TS.explicit || ts === TS.implicit) {
      const buf = new Uint8Array(n * frames * bpp);
      const dv = new DataView(buf.buffer);
      for (let i = 0; i < n * frames; i++) {
        if (bpp === 1) buf[i] = o.pixels[i]! & 0xff;
        else dv.setUint16(2 * i, o.pixels[i]! & 0xffff, true);
      }
      els.push({ tag: 0x7fe00010, vr: bpp === 1 ? 'OB' : 'OW', value: buf });
    } else {
      const fr: Uint8Array[] = [];
      for (let f = 0; f < frames; f++) fr.push(ts === TS.rle ? rleFrame(bpp, o.pixels, f * n, n) : Uint8Array.of(0xff, 0x4f, 0xff, 0x51, 1, 2));
      const body = concat([item(new Uint8Array(0)), ...fr.map((f) => item(pad(f, 0))), tagBytes(0xfffee0dd), u32(0)]);
      els.push({ tag: 0x7fe00010, vr: 'OB', value: body, undefinedLength: true });
    }
  }

  const meta = encode([str(0x00020010, 'UI', ts), str(0x00020002, 'UI', '1.2.840.10008.5.1.4.1.1.2')], false);
  const metaLen: El = { tag: 0x00020000, vr: 'UL', value: u32(meta.length) };
  return concat([new Uint8Array(128), ascii('DICM'), encode([metaLen], false), meta, encode(els, implicit)]);
}

/** Строка в кодировке ISO-8859-5 (DICOM «ISO_IR 144»), как пишут русские имена некоторые аппараты. */
export function iso88595(s: string): Uint8Array {
  return Uint8Array.from(s, (ch) => {
    const c = ch.charCodeAt(0);
    if (c < 0x80) return c;
    if (c >= 0x410 && c <= 0x44f) return c - 0x410 + 0xb0;
    if (c === 0x401) return 0xa1;
    if (c === 0x451) return 0xf1;
    return 0x3f;
  });
}
