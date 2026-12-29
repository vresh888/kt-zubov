import type { Patient, Series, ShotKind } from '../dicom/group';
import type { DicomImage } from '../dicom/types';
import { buildVolume, type Volume } from '../dicom/volume';
import { autoWindow, axial, windowGray, xrayValues } from '../view/gray';

/**
 * Открытые снимки — только в памяти, до закрытия приложения (решение владельца 29.12.2026).
 * Раньше КТ сохранялось в IndexedDB, но на iPhone приложение с настоящим КТ (сотни МБ) перезапускалось:
 * запись большого объёма копирует его ещё раз. Старая база «kt-zuby» стирается при запуске (`clearOldStorage`),
 * чтобы не занимала место на телефоне.
 * Внутри: список пациентов с маленькими картинками и отдельно сами снимки по id.
 */

export interface Thumb { w: number; h: number; gray: Uint8Array }

export interface ShotMeta {
  id: string; // ключ пациента + «#» + UID серии
  kind: ShotKind;
  studyDate: string;
  slices: number; // слоёв в КТ, у рентгена 1
  bytes: number; // сколько памяти занимает
  thumb: Thumb;
}

export interface PatientMeta {
  key: string;
  name: string;
  birthDate: string;
  shots: ShotMeta[]; // новые сверху
}

export type ShotData = { kind: 'ct'; volume: Volume } | { kind: 'xray'; image: DicomImage };

let catalog: PatientMeta[] = [];
const shots = new Map<string, ShotData>();

/** Для тестов: как будто приложение закрыли и открыли. */
export function _resetDb() { catalog = []; shots.clear(); }

/** Стирает снимки, которые прежняя версия сохраняла на телефоне. */
export function clearOldStorage(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve();
    const r = indexedDB.deleteDatabase('kt-zuby');
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
}

export async function loadCatalog(): Promise<PatientMeta[]> {
  return catalog;
}

export async function loadShot(id: string): Promise<ShotData | undefined> {
  return shots.get(id);
}

function write(cat: PatientMeta[], put?: [string, ShotData], del: string[] = []) {
  if (put) shots.set(put[0], put[1]);
  for (const id of del) shots.delete(id);
  catalog = cat;
}

export const shotId = (patientKey: string, s: Series) => patientKey + '#' + s.uid;

/** Готовит снимок: КТ собирается в объём (слои при этом отпускаются), у рентгена берётся сам файл. */
export function prepareShot(s: Series): { data: ShotData; slices: number; bytes: number; thumb: Thumb } {
  if (s.kind === 'ct') {
    const volume = buildVolume(s, undefined, { consume: true });
    return { data: { kind: 'ct', volume }, slices: volume.nz, bytes: volume.data.byteLength, thumb: ctThumb(volume) };
  }
  const image = s.images[0]!;
  return { data: { kind: 'xray', image }, slices: 1, bytes: image.pixels.byteLength, thumb: xrayThumb(image) };
}

/** Добавляет снимок к списку: тот же пациент — та же папка, тот же снимок — заменяется. */
export function addToCatalog(cat: PatientMeta[], p: Pick<PatientMeta, 'key' | 'name' | 'birthDate'>, shot: ShotMeta): PatientMeta[] {
  const out = cat.map((o) => (o.key === p.key ? { ...o, shots: o.shots.filter((s) => s.id !== shot.id) } : o));
  let have = out.find((o) => o.key === p.key);
  if (!have) out.unshift((have = { key: p.key, name: p.name, birthDate: p.birthDate, shots: [] }));
  have.shots.push(shot);
  have.shots.sort((a, b) => b.studyDate.localeCompare(a.studyDate) || order(a.kind) - order(b.kind));
  return out;
}
const order = (k: ShotKind) => ['ct', 'opg', 'pa', 'xray'].indexOf(k);

/**
 * Готовит открытые снимки по одному (так в памяти не копятся слои всех снимков сразу).
 * onShot сообщает обновлённый список после каждого снимка.
 */
export async function saveOpened(patients: Patient[], onShot?: (cat: PatientMeta[], done: number, total: number) => void): Promise<PatientMeta[]> {
  let cat = await loadCatalog();
  const total = patients.reduce((n, p) => n + p.series.length, 0);
  let k = 0;
  for (const p of patients)
    for (const s of p.series) {
      const id = shotId(p.key, s);
      const old = shots.get(id);
      if (old) shots.delete(id); // тот же снимок открыт повторно — старую копию отпускаем до сборки новой
      const { data, slices, bytes, thumb } = prepareShot(s);
      s.images = []; // слои больше не нужны
      cat = addToCatalog(cat, p, { id, kind: s.kind, studyDate: s.studyDate, slices, bytes, thumb });
      write(cat, [id, data]);
      onShot?.(cat, ++k, total);
      await new Promise((r) => setTimeout(r, 0)); // дать экрану обновиться
    }
  return cat;
}

export async function deleteShot(id: string): Promise<PatientMeta[]> {
  const cat = (await loadCatalog()).map((p) => ({ ...p, shots: p.shots.filter((s) => s.id !== id) })).filter((p) => p.shots.length > 0);
  write(cat, undefined, [id]);
  return cat;
}

export async function deletePatient(key: string): Promise<PatientMeta[]> {
  const all = await loadCatalog();
  const ids = all.find((p) => p.key === key)?.shots.map((s) => s.id) ?? [];
  const cat = all.filter((p) => p.key !== key);
  write(cat, undefined, ids);
  return cat;
}

// ——— маленькие картинки для списка ———

const THUMB = 160;

function shrink(gray: Uint8ClampedArray | Uint8Array, w: number, h: number, step: number): Thumb {
  const tw = Math.max(1, Math.floor(w / step)), th = Math.max(1, Math.floor(h / step)), out = new Uint8Array(tw * th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) out[x + y * tw] = gray[(Math.floor(y * step) * w + Math.floor(x * step)) * 4]!;
  return { w: tw, h: th, gray: out };
}

export function ctThumb(v: Volume): Thumb {
  const s = axial(v, Math.floor(v.nz * 0.45));
  const [lo, hi] = autoWindow(s, 0.3, 0.999);
  return shrink(windowGray(s, lo, hi), v.nx, v.ny, Math.max(1, Math.max(v.nx, v.ny) / THUMB));
}

export function xrayThumb(img: DicomImage): Thumb {
  const x = xrayValues(img);
  return shrink(windowGray(x.values, x.lo, x.hi, img.monochrome1), img.cols, img.rows, Math.max(1, Math.max(img.cols, img.rows) / THUMB));
}

/** Серая картинка → RGBA для холста. */
export function thumbRgba(t: Thumb): Uint8ClampedArray {
  const out = new Uint8ClampedArray(t.w * t.h * 4);
  for (let i = 0; i < t.gray.length; i++) { const g = t.gray[i]!; out[4 * i] = out[4 * i + 1] = out[4 * i + 2] = g; out[4 * i + 3] = 255; }
  return out;
}
