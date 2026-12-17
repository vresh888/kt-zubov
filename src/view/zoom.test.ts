import { describe, expect, it } from 'vitest';
import { NO_ZOOM, clampZoom, panBy, toImage, viewBoxOf, zoomAt } from './zoom';

describe('увеличение среза', () => {
  it('точка под пальцами остаётся на месте', () => {
    const z = zoomAt(NO_ZOOM, 4, 0.7, 0.3);
    expect(z.k).toBe(4);
    const [ix, iy] = toImage(z, 0.7, 0.3);
    expect(ix).toBeCloseTo(0.7);
    expect(iy).toBeCloseTo(0.3);
  });

  it('не меньше исходного и не больше 8 раз; картинка не уезжает из рамки', () => {
    expect(zoomAt(NO_ZOOM, 0.5, 0.5, 0.5)).toEqual(NO_ZOOM);
    expect(zoomAt(NO_ZOOM, 100, 0.5, 0.5).k).toBe(8);
    const z = panBy(zoomAt(NO_ZOOM, 2, 0.5, 0.5), 5, -5);
    expect(z).toEqual({ k: 2, ox: 0, oy: -1 });
    expect(toImage(z, 0, 0)[0]).toBe(0); // левый край картинки у левого края рамки
    expect(toImage(z, 1, 1)[1]).toBe(1); // нижний край — у нижнего
  });

  it('обратно до 1 — сдвиг сбрасывается; видимая часть для линий поверх', () => {
    expect(clampZoom({ k: 1, ox: -0.3, oy: -0.2 })).toEqual(NO_ZOOM);
    expect(viewBoxOf({ k: 2, ox: -0.5, oy: 0 })).toBe('0.25 0 0.5 0.5');
  });
});
