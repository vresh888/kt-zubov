import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Patient, Series } from '../dicom/group';
import type { DicomImage } from '../dicom/types';
import { _resetDb, deletePatient, deleteShot, loadCatalog, loadShot, saveOpened } from './shelf';

const img = (o: Partial<DicomImage>): DicomImage => ({
  fileName: 'f', patientId: 'P', patientName: 'X', birthDate: '', studyDate: '', seriesUid: 's', modality: 'CT',
  rows: 8, cols: 8, frames: 1, instance: 0, slope: 1, intercept: 0, monochrome1: false, signed: true,
  pixels: new Int16Array(64), pixelSpacing: [0.25, 0.25], orientation: [1, 0, 0, 0, 1, 0], ...o,
});
const ct = (uid: string, date: string): Series => ({
  uid, kind: 'ct', modality: 'CT', studyDate: date,
  images: Array.from({ length: 24 }, (_, z) => img({ position: [0, 0, z * 0.25], pixels: new Int16Array(64).map((_, i) => (i + z) * 10) })),
});
const pa = (uid: string, date: string): Series => ({ uid, kind: 'pa', modality: 'IO', studyDate: date, images: [img({ modality: 'IO', pixels: new Uint16Array(64).fill(500) })] });
const patient = (key: string, name: string, series: Series[]): Patient => ({ key, name, birthDate: '19800101', series });

beforeEach(async () => {
  _resetDb();
  await new Promise<void>((r) => { const d = indexedDB.deleteDatabase('kt-zuby'); d.onsuccess = d.onerror = d.onblocked = () => r(); });
});

describe('снимки на телефоне', () => {
  it('сохраняет пациентов и снимки; после перезапуска список и снимки на месте', async () => {
    const steps: number[] = [];
    await saveOpened([patient('id:1', 'Морозова Анна', [ct('c1', '20261201'), pa('p1', '20261210')])], (_, k) => steps.push(k));
    expect(steps).toEqual([1, 2]);
    _resetDb(); // как будто приложение закрыли и открыли
    const cat = await loadCatalog();
    expect(cat).toHaveLength(1);
    expect(cat[0]!.shots.map((s) => s.kind)).toEqual(['pa', 'ct']); // новые сверху
    const c = cat[0]!.shots[1]!;
    expect(c.slices).toBe(24);
    expect(c.thumb.w).toBe(8);
    const data = await loadShot(c.id);
    expect(data?.kind).toBe('ct');
    if (data?.kind === 'ct') {
      expect([data.volume.nx, data.volume.ny, data.volume.nz]).toEqual([8, 8, 24]);
      expect(data.volume.data[64]).toBe(10);
    }
    const x = await loadShot(cat[0]!.shots[0]!.id);
    expect(x?.kind === 'xray' && x.image.pixels[0]).toBe(500);
  });

  it('тот же архив второй раз — снимки не двоятся; новый снимок того же пациента — в ту же папку', async () => {
    await saveOpened([patient('id:1', 'Морозова Анна', [pa('p1', '20261210')])]);
    await saveOpened([patient('id:1', 'Морозова Анна', [pa('p1', '20261210'), pa('p2', '20261215')])]);
    await saveOpened([patient('id:2', 'Ким Лев', [pa('p9', '20261101')])]);
    const cat = await loadCatalog();
    expect(cat.map((p) => p.name)).toEqual(['Ким Лев', 'Морозова Анна']);
    expect(cat[1]!.shots.map((s) => s.id)).toEqual(['id:1#p2', 'id:1#p1']);
  });

  it('удаление снимка и пациента убирает и сам снимок', async () => {
    await saveOpened([patient('id:1', 'А', [pa('p1', '1'), pa('p2', '2')]), patient('id:2', 'Б', [pa('p3', '3')])]);
    let cat = await deleteShot('id:1#p1');
    expect(cat.find((p) => p.key === 'id:1')!.shots.map((s) => s.id)).toEqual(['id:1#p2']);
    expect(await loadShot('id:1#p1')).toBeUndefined();
    cat = await deleteShot('id:1#p2'); // последний снимок — пациент пропадает из списка
    expect(cat.map((p) => p.key)).toEqual(['id:2']);
    cat = await deletePatient('id:2');
    expect(cat).toEqual([]);
    expect(await loadShot('id:2#p3')).toBeUndefined();
    expect(await loadCatalog()).toEqual([]);
  });
});
