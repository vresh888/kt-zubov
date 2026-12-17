import { describe, expect, it } from 'vitest';
import { groupImages } from './group';
import type { DicomImage } from './types';

const img = (o: Partial<DicomImage>): DicomImage => ({
  fileName: 'f', patientId: '', patientName: 'Ivanov Ivan', birthDate: '19800101', studyDate: '20261201', seriesUid: 's', modality: 'DX',
  rows: 2, cols: 2, frames: 1, instance: 0, slope: 1, intercept: 0, monochrome1: false, signed: false, pixels: new Uint16Array(4), ...o,
});

describe('groupImages', () => {
  it('пациент по ID, иначе по имени и дате рождения', () => {
    const ps = groupImages([
      img({ patientId: 'A', seriesUid: '1' }),
      img({ patientId: 'A', patientName: 'Другое написание', seriesUid: '2' }),
      img({ patientId: '', patientName: 'Kim Lev', birthDate: '19900101', seriesUid: '3' }),
      img({ patientId: '', patientName: 'Kim Lev', birthDate: '19900101', seriesUid: '4' }),
      img({ patientId: '', patientName: 'Kim Lev', birthDate: '19910101', seriesUid: '5' }),
    ]);
    expect(ps.map((p) => p.series.length).sort()).toEqual([1, 2, 2]);
  });

  it('вид снимка: CT, много слоёв, многокадровый, IO, PX, прочее', () => {
    const kinds = (imgs: DicomImage[]) => groupImages(imgs)[0]!.series[0]!.kind;
    expect(kinds([img({ modality: 'CT' })])).toBe('ct');
    expect(kinds(Array.from({ length: 20 }, () => img({ modality: 'OT' })))).toBe('ct');
    expect(kinds([img({ modality: 'OT', frames: 300 })])).toBe('ct');
    expect(kinds([img({ modality: 'IO' })])).toBe('pa');
    expect(kinds([img({ modality: 'PX' })])).toBe('opg');
    expect(kinds([img({ modality: 'DX' })])).toBe('xray');
  });

  it('серии в пациенте — новые сверху', () => {
    const p = groupImages([img({ seriesUid: 'old', studyDate: '20260101' }), img({ seriesUid: 'new', studyDate: '20261212' })])[0]!;
    expect(p.series.map((s) => s.uid)).toEqual(['new', 'old']);
  });
});
