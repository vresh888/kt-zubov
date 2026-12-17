import { Unzip, UnzipInflate, type UnzipFile } from 'fflate';
import { parseDicom } from './parse';
import { groupImages, type Patient } from './group';
import { DicomError, REASON_TEXT, type DicomImage } from './types';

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
const SKIP = /(^|\/)(__MACOSX\/|\.)|\.(exe|dll|ocx|sys|ini|inf|txt|htm|html|xml|pdf|jpg|jpeg|png|gif|bmp|ico|js|css|json|cab|msi|bat|cmd|lnk)$/i;

/**
 * Открывает выбранные файлы: zip-архивы распаковываются по одному файлу за раз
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
      images.push(parseDicom(bytes, name));
    } catch (e) {
      if (e instanceof DicomError) {
        if (e.reason !== 'not-dicom' && e.reason !== 'no-pixels') failed.push({ fileName: name, reason: REASON_TEXT[e.reason] });
      } else failed.push({ fileName: name, reason: 'файл повреждён' });
    }
  };

  for (const f of files) {
    const head = new Uint8Array(await f.blob.slice(0, 4).arrayBuffer());
    const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
    if (!isZip) {
      take(f.name, new Uint8Array(await f.blob.arrayBuffer()));
      bytesRead += f.blob.size;
      report();
      continue;
    }
    const unzip = new Unzip((entry: UnzipFile) => {
      if (entry.name.endsWith('/') || SKIP.test(entry.name)) return;
      const chunks: Uint8Array[] = [];
      entry.ondata = (err, data, final) => {
        if (err) { failed.push({ fileName: entry.name, reason: 'файл повреждён' }); return; }
        chunks.push(data);
        if (final) take(entry.name, join(chunks));
      };
      entry.start();
    });
    unzip.register(UnzipInflate);
    const reader = f.blob.stream().getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) { unzip.push(new Uint8Array(0), true); break; }
      unzip.push(value);
      bytesRead += value.length;
      report();
      await new Promise((r) => setTimeout(r, 0)); // дать экрану обновить строку прогресса
    }
  }
  report();
  return { patients: groupImages(images), failed };
}

function join(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]!;
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
