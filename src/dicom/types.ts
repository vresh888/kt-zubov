/** Один файл DICOM: сведения о снимке и пиксели всех его кадров. */
export interface DicomImage {
  fileName: string;
  patientId: string;
  patientName: string; // «Фамилия Имя Отчество», без «^»
  birthDate: string; // ГГГГММДД или ''
  studyDate: string; // ГГГГММДД или ''
  seriesUid: string;
  modality: string; // CT, IO, PX, DX, CR …
  rows: number;
  cols: number;
  frames: number;
  pixelSpacing?: [number, number]; // мм: между строками, между столбцами
  position?: [number, number, number]; // мм, левый верхний угол первого кадра
  orientation?: number[]; // 6 чисел: направление строки и столбца
  framePositions?: [number, number, number][]; // многокадровый файл
  instance: number;
  sliceGap?: number; // мм между слоями, если известно
  slope: number;
  intercept: number;
  monochrome1: boolean; // true — светлое значит «пусто» (негатив)
  signed: boolean;
  pixels: Int16Array | Uint16Array; // rows × cols × frames, необработанные значения
}

export type DicomErrorReason = 'not-dicom' | 'no-pixels' | 'unsupported-compression' | 'unsupported-color';

export class DicomError extends Error {
  constructor(public reason: DicomErrorReason, detail = '') {
    super(reason + (detail ? ': ' + detail : ''));
  }
}

/** Понятная врачу причина, почему файл не открылся. */
export const REASON_TEXT: Record<DicomErrorReason, string> = {
  'not-dicom': 'это не снимок DICOM',
  'no-pixels': 'в файле нет изображения',
  'unsupported-compression': 'такой формат сжатия пока не поддерживается',
  'unsupported-color': 'цветные снимки не поддерживаются',
};
