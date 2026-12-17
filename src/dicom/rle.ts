/**
 * Распаковка одного кадра DICOM RLE (PS3.5 приложение G) в значения пикселей.
 * Сегменты: на каждый байт пикселя свой, старший байт — первый.
 */
export function decodeRleFrame(src: Uint8Array, pixelCount: number, bytesPerPixel: number): Uint16Array {
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const segments = dv.getUint32(0, true);
  if (segments !== bytesPerPixel) throw new Error(`RLE: ожидалось ${bytesPerPixel} сегм., в файле ${segments}`);
  const out = new Uint16Array(pixelCount);
  for (let s = 0; s < segments; s++) {
    const start = dv.getUint32(4 + 4 * s, true);
    const end = s + 1 < segments ? dv.getUint32(8 + 4 * s, true) : src.length;
    const shift = 8 * (bytesPerPixel - 1 - s);
    let i = start, o = 0;
    while (i < end && o < pixelCount) {
      const n = src[i++]!;
      if (n < 128) { // n+1 байт как есть
        for (let k = 0; k <= n && o < pixelCount; k++) out[o++]! |= src[i++]! << shift;
      } else if (n > 128) { // следующий байт 257−n раз
        const b = src[i++]! << shift;
        for (let k = 0; k < 257 - n && o < pixelCount; k++) out[o++]! |= b;
      }
      // n === 128 — пропуск
    }
  }
  return out;
}
