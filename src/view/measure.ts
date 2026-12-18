/** Точка на картинке: доли ширины и высоты (0…1). */
export type Pt = [number, number];

/** Длина ломаной в миллиметрах. wMm, hMm — ширина и высота всей картинки в мм. */
export function pathMm(pts: Pt[], wMm: number, hMm: number): number {
  let L = 0;
  pts.forEach(([x, y], i) => {
    const prev = pts[i - 1];
    if (prev) L += Math.hypot((x - prev[0]) * wMm, (y - prev[1]) * hMm);
  });
  return L;
}

/** «12,4» — одна цифра после запятой, как пишут врачи. */
export const fmtMm = (mm: number) => mm.toFixed(1).replace('.', ',');
