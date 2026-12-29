import { Unzip, UnzipInflate, type UnzipFile } from 'fflate';
import { parseDicom } from './parse';
import { groupImages, type Patient } from './group';
import { DicomError, REASON_TEXT, type DicomImage } from './types';
import { readZipDirectory, readZipEntry, ZipError } from './zip';

export interface OpenResult {
  patients: Patient[];
  failed: { fileName: string; reason: string }[];
}

export interface OpenProgress {
  bytesRead: number;
  totalBytes: number;
  images: number;
}

// Заведомо не снимки: их не распаковываем, чтобы не тратить память и время.
const SKIP = /(^|\/)(__MACOSX\/|\.)|\.(exe|dll|ocx|sys|ini|inf|txt|htm|html|xml|pdf|jpg|jpeg|png|gif|bmp|ico|js|css|json|cab|msi|bat|cmd|lnk|npj|picasso)$/i;

/**
 * Слой КТ больше этого (точек) уменьшается вдвое сразу при чтении: настоящее КТ (900×900, 800 слоёв)
 * в полном размере занимает 1,2 ГБ, и Safari на iPhone закрывает страницу. Сохраняемый объём
 * такого КТ и раньше был уменьшен вдвое, так что качество снимка не меняется.
 */
export const CT_SLICE_MAX = 512 * 512;

/**
 * Открывает выбранные файлы: zip-архивы читаются по оглавлению по одному файлу
 * (на телефоне не держим весь архив в распакованном виде), каждый файл разбирается как DICOM.
 * Не снимки пропускаются молча, снимки в неподдерживаемом формате — в failed с причиной.
 */
export async function openFiles(files: { name: string; blob: Blob }[], onProgress?: (p: OpenProgress) => void): Promise<OpenResult> {
  const images: DicomImage[] = [];
  const failed: OpenResult['failed'] = [];
  const totalBytes = files.reduce((n, f) => n + f.blob.size, 0);
  let bytesRead = 0;
  const report = () => onProgress?.({ bytesRead, totalBytes, images: images.length });

  const take = (name: string, bytes: Uint8Array) => {
    try {
      images.push(shrinkCtSlice(parseDicom(bytes, name)));
    } catch (e) {
      if (e instanceof DicomError) {
        if (e.reason !== 'not-dicom' && e.reason !== 'no-pixels') failed.push({ fileName: name, reason: REASON_TEXT[e.reason] });
      } else failed.push({ fileName: name, reason: 'файл повреждён' });
    }
  };

  for (const f of files) {
    const head = new Uint8Array(await f.blob.slice(0, 4).arrayBuffer());
    const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
    const start = bytesRead;
    if (!isZip) take(f.name, new Uint8Array(await f.blob.arrayBuffer()));
    else {
      let entries;
      try {
        entries = await readZipDirectory(f.blob);
      } catch (e) {
        if (!(e instanceof ZipError)) throw e;
        await streamZip(f.blob, take, (n) => { bytesRead += n; report(); }); // оглавления нет (архив обрезан) — читаем подряд
      }
      for (const e of entries ?? []) {
        if (!e.name.endsWith('/') && !SKIP.test(e.name)) {
          try {
            take(e.name, await readZipEntry(f.blob, e));
          } catch (err) {
            failed.push({ fileName: e.name, reason: err instanceof ZipError ? err.message : 'файл повреждён' });
          }
          await new Promise((r) => setTimeout(r, 0)); // дать экрану обновить строку прогресса
        }
        bytesRead += e.compressedSize;
        report();
      }
    }
    bytesRead = start + f.blob.size;
    report();
  }
  return { patients: groupImages(images), failed };
}

/** Чтение архива подряд — только если у него нет оглавления. */
async function streamZip(blob: Blob, take: (name: string, bytes: Uint8Array) => void, onRead: (n: number) => void) {
  const unzip = new Unzip((entry: UnzipFile) => {
    if (entry.name.endsWith('/') || SKIP.test(entry.name)) return;
    const chunks: Uint8Array[] = [];
    let bad = false;
    entry.ondata = (err, data, final) => {
      if (bad) return;
      if (err) { bad = true; return; }
      chunks.push(data);
      if (final) take(entry.name, join(chunks));
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  const reader = blob.stream().getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) { unzip.push(new Uint8Array(0), true); break; }
    unzip.push(value);
    onRead(value.length);
    await new Promise((r) => setTimeout(r, 0));
  }
}

/** Большой слой КТ → вдвое меньше по ширине и высоте (среднее 2×2), размер точки вдвое больше. */
export function shrinkCtSlice(img: DicomImage): DicomImage {
  if (img.modality !== 'CT' || img.rows * img.cols <= CT_SLICE_MAX) return img;
  const rows = img.rows >> 1, cols = img.cols >> 1, n = img.rows * img.cols, m = rows * cols;
  const out = img.pixels instanceof Int16Array ? new Int16Array(m * img.frames) : new Uint16Array(m * img.frames);
  for (let f = 0; f < img.frames; f++)
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const i = f * n + 2 * y * img.cols + 2 * x;
        out[f * m + y * cols + x] = Math.round((img.pixels[i]! + img.pixels[i + 1]! + img.pixels[i + img.cols]! + img.pixels[i + img.cols + 1]!) / 4);
      }
  const res: DicomImage = { ...img, rows, cols, pixels: out };
  if (img.pixelSpacing) res.pixelSpacing = [img.pixelSpacing[0] * 2, img.pixelSpacing[1] * 2];
  return res;
}

function join(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]!;
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
