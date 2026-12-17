import { describe, expect, it } from 'vitest';
import { adjustWindow, autoWindow, windowGray } from './gray';

describe('серые пиксели', () => {
  it('окно: lo → чёрный, hi → белый, негатив переворачивается', () => {
    const g = windowGray([0, 50, 100, 200], 0, 100);
    expect([g[0], g[8], g[12], g[3]]).toEqual([0, 255, 255, 255]);
    expect(Math.abs(g[4]! - 127.5)).toBeLessThanOrEqual(1);
    const inv = windowGray([0, 100], 0, 100, true);
    expect([inv[0], inv[4]]).toEqual([255, 0]);
  });

  it('окно по умолчанию отсекает редкие выбросы', () => {
    const v = Array.from({ length: 1000 }, (_, i) => (i === 999 ? 99999 : i % 100));
    expect(autoWindow(v)).toEqual([0, 99]);
  });

  it('яркость светлее — окно вниз; контраст выше — окно уже', () => {
    expect(adjustWindow(0, 100, 0, 0)).toEqual([0, 100]);
    const [lo, hi] = adjustWindow(0, 100, 50, 0);
    expect(lo).toBeLessThan(0);
    expect(hi - lo).toBeCloseTo(100);
    const [a, b] = adjustWindow(0, 100, 0, 25);
    expect(b - a).toBeCloseTo(50);
  });
});
