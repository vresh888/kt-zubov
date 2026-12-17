/**
 * Увеличение картинки: k — во сколько раз, ox/oy — сдвиг в долях рамки (0 и меньше).
 * На экране: transform-origin 0 0; translate(ox·100%, oy·100%) scale(k).
 * Точка рамки (fx, fy) в долях 0…1 показывает точку картинки ((fx − ox)/k, (fy − oy)/k).
 */
export interface Zoom { k: number; ox: number; oy: number }

export const NO_ZOOM: Zoom = { k: 1, ox: 0, oy: 0 };
export const MAX_ZOOM = 8;

/** Сдвиг не даёт картинке уехать из рамки: края картинки всегда за краями рамки. */
export function clampZoom(z: Zoom): Zoom {
  const k = Math.max(1, Math.min(MAX_ZOOM, z.k));
  const c = (o: number) => Math.max(1 - k, Math.min(0, o));
  return { k, ox: c(z.ox), oy: c(z.oy) };
}

/** Точка рамки → точка картинки (доли 0…1). */
export const toImage = (z: Zoom, fx: number, fy: number): [number, number] => [(fx - z.ox) / z.k, (fy - z.oy) / z.k];

/** Увеличить в factor раз так, чтобы точка картинки под пальцами (fx, fy) осталась на месте. */
export function zoomAt(z: Zoom, factor: number, fx: number, fy: number): Zoom {
  const k = Math.max(1, Math.min(MAX_ZOOM, z.k * factor));
  const [ix, iy] = toImage(z, fx, fy);
  return clampZoom({ k, ox: fx - ix * k, oy: fy - iy * k });
}

/** Сдвинуть на (dx, dy) долей рамки. */
export const panBy = (z: Zoom, dx: number, dy: number): Zoom => clampZoom({ k: z.k, ox: z.ox + dx, oy: z.oy + dy });

/** Видимая часть картинки для SVG поверх (viewBox в долях картинки). */
export const viewBoxOf = (z: Zoom) => `${-z.ox / z.k} ${-z.oy / z.k} ${1 / z.k} ${1 / z.k}`;
