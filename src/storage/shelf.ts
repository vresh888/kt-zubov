import type { Patient, Series, ShotKind } from '../dicom/group';
import type { DicomImage } from '../dicom/types';
import { buildVolume, type Volume } from '../dicom/volume';
import { autoWindow, axial, windowGray, xrayValues } from '../view/gray';

/**
 * Снимки на телефоне (IndexedDB, база «kt-zuby»):
 * - в «meta» под ключом «catalog» — список пациентов и их снимков с маленькими картинками (открывается сразу);
 * - в «shots» под id снимка — сам снимок: КТ уже собранным объёмом, рентген — как прочитан из файла.
 * Так список не тянет за собой сотни мегабайт, а КТ открывается без повторной распаковки архива.
 */

export interface Thumb { w: number; h: number; gray: Uint8Array }

export interface ShotMeta {
  id: string; // ключ пациента + «#» + UID серии
  kind: ShotKind;
  studyDate: string;
  slices: number; // слоёв в КТ, у рентгена 1
  bytes: number; // сколько места занимает
  thumb: Thumb;
}

export interface PatientMeta {
  key: string;
  name: string;
  birthDate: string;
  shots: ShotMeta[]; // новые сверху
}

export type ShotData = { kind: 'ct'; volume: Volume } | { kind: 'xray'; image: DicomImage };

const DB = 'kt-zuby', META = 'meta', SHOTS = 'shots';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(META);
      r.result.createObjectStore(SHOTS);
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

let dbp: Promise<IDBDatabase> | null = null;
const db = () => (dbp ??= openDb());
/** Для тестов: забыть открытую базу. */
export function _resetDb() { dbp?.then((d) => d.close()); dbp = null; }

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error ?? new Error('abort')); });

export async function loadCatalog(): Promise<PatientMeta[]> {
  const t = (await db()).transaction(META);
  return ((await req(t.objectStore(META).get('catalog'))) as PatientMeta[] | undefined) ?? [];
}

export async function loadShot(id: string): Promise<ShotData | undefined> {
  const t = (await db()).transaction(SHOTS);
  return (await req(t.objectStore(SHOTS).get(id))) as ShotData | undefined;
}

/** Записывает снимок и обновлённый список одной операцией: или оба, или ничего. */
async function write(catalog: PatientMeta[], put?: [string, ShotData], del: string[] = []) {
  const t = (await db()).transaction([META, SHOTS], 'readwrite');
  if (put) t.objectStore(SHOTS).put(put[1], put[0]);
  for (const id of del) t.objectStore(SHOTS).delete(id);
  t.objectStore(META).put(catalog, 'catalog');
  await done(t);
}

export const shotId = (patientKey: string, s: Series) => patientKey + '#' + s.uid;

/** Готовит снимок к хранению: КТ собирается в объём, у рентгена берётся сам файл. */
export function prepareShot(s: Series): { data: ShotData; slices: number; bytes: number; thumb: Thumb } {
  if (s.kind === 'ct') {
    const volume = buildVolume(s);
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
 * Сохраняет открытые снимки по одному (так на телефоне в памяти не копятся все объёмы сразу).
 * onShot сообщает обновлённый список после каждого снимка.
 */
export async function saveOpened(patients: Patient[], onShot?: (cat: PatientMeta[], done: number, total: number) => void): Promise<PatientMeta[]> {
  let cat = await loadCatalog();
  const total = patients.reduce((n, p) => n + p.series.length, 0);
  let k = 0;
  for (const p of patients)
    for (const s of p.series) {
      const id = shotId(p.key, s);
      const { data, slices, bytes, thumb } = prepareShot(s);
      s.images = []; // слои больше не нужны: объём собран, отпускаем память до записи
      cat = addToCatalog(cat, p, { id, kind: s.kind, studyDate: s.studyDate, slices, bytes, thumb });
      await write(cat, [id, data]);
      onShot?.(cat, ++k, total);
      await new Promise((r) => setTimeout(r, 0)); // дать экрану обновиться
    }
  return cat;
}

export async function deleteShot(id: string): Promise<PatientMeta[]> {
  const cat = (await loadCatalog()).map((p) => ({ ...p, shots: p.shots.filter((s) => s.id !== id) })).filter((p) => p.shots.length > 0);
  await write(cat, undefined, [id]);
  return cat;
}

export async function deletePatient(key: string): Promise<PatientMeta[]> {
  const all = await loadCatalog();
  const ids = all.find((p) => p.key === key)?.shots.map((s) => s.id) ?? [];
  const cat = all.filter((p) => p.key !== key);
  await write(cat, undefined, ids);
  return cat;
}

/** Просит браузер не стирать снимки самому, когда мало места; и сколько занято / доступно. */
export async function storageInfo(): Promise<{ used: number; quota: number; persisted: boolean } | null> {
  const st = (globalThis.navigator as Navigator | undefined)?.storage;
  if (!st?.estimate) return null;
  const persisted = (await st.persisted?.()) || (await st.persist?.().catch(() => false)) || false;
  const e = await st.estimate();
  return { used: e.usage ?? 0, quota: e.quota ?? 0, persisted };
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
