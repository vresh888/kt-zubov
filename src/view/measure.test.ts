import { describe, expect, it } from 'vitest';
import { fmtMm, pathMm } from './measure';

describe('длина канала', () => {
  it('меньше двух точек — ноль', () => {
    expect(pathMm([], 30, 40)).toBe(0);
    expect(pathMm([[0.5, 0.5]], 30, 40)).toBe(0);
  });
  it('складывает отрезки в мм с учётом разного масштаба по ширине и высоте', () => {
    // снимок 30 × 40 мм: вниз на четверть (10 мм), потом вправо на треть (10 мм)
    expect(pathMm([[0.5, 0.25], [0.5, 0.5], [0.5 + 1 / 3, 0.5]], 30, 40)).toBeCloseTo(20, 6);
    // наискосок 3-4-5
    expect(pathMm([[0, 0], [0.1, 0.1]], 30, 40)).toBeCloseTo(5, 6);
  });
  it('пишет с запятой и одной цифрой', () => {
    expect(fmtMm(21.46)).toBe('21,5');
    expect(fmtMm(0)).toBe('0,0');
  });
});
