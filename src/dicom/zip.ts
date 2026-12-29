import { inflateSync } from 'fflate';

/**
 * Чтение zip по оглавлению (central directory) в конце архива: файлы берутся из архива по одному
 * через blob.slice, ненужные (установщик программы, PDF) не читаются вовсе.
 * Читать архив подряд нельзя: внутри установщиков .exe бывают свои zip-архивы, и распаковщик
 * принимает их куски за файлы (на настоящем КТ это давало 216 ложных «файл повреждён»).
 */

export interface ZipEntry {
  name: string;
  method: number; // 0 — без сжатия, 8 — deflate
  encrypted: boolean;
  compressedSize: number;
  size: number;
  headerOffset: number; // где в архиве начинается локальный заголовок файла
}

export class ZipError extends Error {}

const u16 = (d: DataView, o: number) => d.getUint16(o, true);
const u32 = (d: DataView, o: number) => d.getUint32(o, true);
const u64 = (d: DataView, o: number) => u32(d, o) + u32(d, o + 4) * 2 ** 32;
const view = async (blob: Blob, start: number, end: number) => new DataView(await blob.slice(start, end).arrayBuffer());

/** Оглавление архива. Бросает ZipError, если оглавления нет (архив обрезан или это не zip). */
export async function readZipDirectory(blob: Blob): Promise<ZipEntry[]> {
  // конец оглавления: подпись PK\5\6, после неё до 64 КБ комментария
  const tailStart = Math.max(0, blob.size - 22 - 0xffff);
  const tail = await view(blob, tailStart, blob.size);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ZipError('нет оглавления');
  let count = u16(tail, eocd + 10), cdSize = u32(tail, eocd + 12), cdOffset = u32(tail, eocd + 16);

  // ZIP64: настоящие числа лежат в отдельной записи перед концом оглавления
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const loc = eocd - 20;
    if (loc < 0 || u32(tail, loc) !== 0x07064b50) throw new ZipError('нет оглавления zip64');
    const rec = await view(blob, u64(tail, loc + 8), u64(tail, loc + 8) + 56);
    if (u32(rec, 0) !== 0x06064b50) throw new ZipError('нет оглавления zip64');
    count = u64(rec, 32); cdSize = u64(rec, 40); cdOffset = u64(rec, 48);
  }

  const cd = await view(blob, cdOffset, cdOffset + cdSize);
  const entries: ZipEntry[] = [];
  const utf8 = new TextDecoder('utf-8'), dos = new TextDecoder('ibm866'); // имена из Windows без флага UTF-8 — в кодировке DOS
  let o = 0;
  for (let k = 0; k < count; k++) {
    if (o + 46 > cd.byteLength || u32(cd, o) !== 0x02014b50) throw new ZipError('оглавление повреждено');
    const flags = u16(cd, o + 8), nameLen = u16(cd, o + 28), extraLen = u16(cd, o + 30), commentLen = u16(cd, o + 32);
    let compressedSize = u32(cd, o + 20), size = u32(cd, o + 24), headerOffset = u32(cd, o + 42);
    const nameBytes = new Uint8Array(cd.buffer, cd.byteOffset + o + 46, nameLen);
    // поле zip64 с размерами и сдвигом, если обычные поля переполнены
    let e = o + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = u16(cd, e), len = u16(cd, e + 2);
      if (id === 0x0001) {
        let p = e + 4;
        if (size === 0xffffffff) { size = u64(cd, p); p += 8; }
        if (compressedSize === 0xffffffff) { compressedSize = u64(cd, p); p += 8; }
        if (headerOffset === 0xffffffff) headerOffset = u64(cd, p);
      }
      e += 4 + len;
    }
    entries.push({
      name: (flags & 0x800 ? utf8 : dos).decode(nameBytes),
      method: u16(cd, o + 10),
      encrypted: (flags & 1) === 1,
      compressedSize, size, headerOffset,
    });
    o = extraEnd + commentLen;
  }
  return entries;
}

/** Распакованное содержимое одного файла архива. */
export async function readZipEntry(blob: Blob, e: ZipEntry): Promise<Uint8Array> {
  if (e.encrypted) throw new ZipError('файл в архиве защищён паролем');
  const h = await view(blob, e.headerOffset, e.headerOffset + 30);
  if (u32(h, 0) !== 0x04034b50) throw new ZipError('файл в архиве повреждён');
  const start = e.headerOffset + 30 + u16(h, 26) + u16(h, 28);
  const data = new Uint8Array(await blob.slice(start, start + e.compressedSize).arrayBuffer());
  if (e.method === 0) return data;
  if (e.method === 8) return inflateSync(data, { out: new Uint8Array(e.size) });
  throw new ZipError('неизвестный способ сжатия в архиве');
}
