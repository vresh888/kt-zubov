import type { DicomImage } from './types';

/** Вид снимка: КТ, прицельный, панорамный (ОПТГ), прочий рентген. */
export type ShotKind = 'ct' | 'pa' | 'opg' | 'xray';

export interface Series {
  uid: string;
  kind: ShotKind;
  modality: string;
  studyDate: string;
  images: DicomImage[];
}

export interface Patient {
  key: string;
  name: string;
  birthDate: string;
  series: Series[];
}

export const KIND_TEXT: Record<ShotKind, string> = { ct: 'КТ', pa: 'Прицельный', opg: 'ОПТГ', xray: 'Рентген' };

const CT_MIN_SLICES = 20;

export function kindOf(modality: string, images: DicomImage[]): ShotKind {
  const slices = images.reduce((n, i) => n + i.frames, 0);
  if (modality === 'CT' || slices >= CT_MIN_SLICES) return 'ct';
  if (modality === 'IO') return 'pa';
  if (modality === 'PX') return 'opg';
  return 'xray';
}

export const patientKey = (i: DicomImage) => (i.patientId ? 'id:' + i.patientId : 'nm:' + i.patientName.toLowerCase() + '|' + i.birthDate);

/** Раскладывает снимки по пациентам и сериям. */
export function groupImages(images: DicomImage[]): Patient[] {
  const patients = new Map<string, Patient>();
  const series = new Map<string, Series>();
  for (const im of images) {
    const key = patientKey(im);
    let p = patients.get(key);
    if (!p) patients.set(key, (p = { key, name: im.patientName || 'Без имени', birthDate: im.birthDate, series: [] }));
    const sKey = key + '#' + im.seriesUid;
    let s = series.get(sKey);
    if (!s) { series.set(sKey, (s = { uid: im.seriesUid, kind: 'xray', modality: im.modality, studyDate: im.studyDate, images: [] })); p.series.push(s); }
    s.images.push(im);
  }
  for (const s of series.values()) s.kind = kindOf(s.modality, s.images);
  for (const p of patients.values()) p.series.sort((a, b) => b.studyDate.localeCompare(a.studyDate) || order(a.kind) - order(b.kind));
  return [...patients.values()];
}

const order = (k: ShotKind) => ['ct', 'opg', 'pa', 'xray'].indexOf(k);
