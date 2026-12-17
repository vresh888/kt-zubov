# Чтение снимков (zip / DICOM) — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Открыть на телефоне zip или файлы DICOM, разложить по пациентам и видам снимков, собрать объём КТ и показать срез / рентген на простом экране.

**Architecture:** Чистые функции в `src/dicom/` (разбор файла, распаковка, раскладка, объём) с тестами на синтетических DICOM, которые тесты пишут сами. Экран на Preact показывает результат; хранения в IndexedDB на этом шаге нет (следующий шаг).

**Tech Stack:** TypeScript, Vite 6, Preact 10, Vitest 3, dicom-parser, fflate.

**Spec:** `docs/superpowers/specs/2026-12-17-ct-viewer-design.md`, `CLAUDE.md`, макет `prototype/mockup.html`.

## Global Constraints
- Только на телефоне: никаких сетевых запросов со снимками.
- Тексты интерфейса по-русски. Цвета и шрифты как в макете (Onest, Unbounded; #0B1B33, #EEF1F5, #1F6B45).
- Сжатые форматы JPEG Lossless / JPEG 2000 на этом шаге не читаются: снимок попадает в список «не удалось открыть» с причиной «формат сжатия пока не поддерживается», остальные файлы открываются.
- Тестовые данные только синтетические.

## Review Focus
- В архиве лишние файлы (программа-просмотрщик, DICOMDIR, картинки) — пропускаются молча, КТ открывается.
- Слои КТ в архиве перемешаны и названы как попало — порядок по положению слоя, не по имени файла.
- КТ одним многокадровым файлом (NumberOfFrames > 1) — открывается как объём.
- Рентген с MONOCHROME1 — показывается не негативом (кость светлая).
- Пустой архив или ни одного DICOM — понятное сообщение, не падение.

---

### Task 1: Каркас проекта
**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/styles.css`, `.gitignore`, `.claude/launch.json`; шрифты из `prototype/fonts` → `src/assets/fonts`.
- [ ] Настройки как в `dentist-app` (base './', preact, vitest node). Зависимости: preact, dicom-parser, fflate; dev: vite, @preact/preset-vite, typescript, vitest.
- [ ] `npm install`, `npm run build` проходит; `git init`, коммит.

### Task 2: Разбор файла DICOM
**Files:** Create `src/dicom/types.ts`, `src/dicom/parse.ts`, `src/dicom/rle.ts`, `src/dicom/testing/makeDicom.ts`; Test `src/dicom/parse.test.ts`.
**Interfaces — Produces:**
- `interface DicomImage { patientId: string; patientName: string; birthDate: string; studyDate: string; seriesUid: string; modality: string; rows: number; cols: number; frames: number; pixelSpacing?: [number, number]; position?: [number, number, number]; orientation?: number[]; instance: number; sliceGap?: number; slope: number; intercept: number; monochrome1: boolean; signed: boolean; pixels: Int16Array | Uint16Array; fileName: string }`
- `parseDicom(bytes: Uint8Array, fileName: string): DicomImage` — бросает `DicomError(reason: 'not-dicom' | 'unsupported-compression' | 'no-pixels')`.
- `makeDicom(opts): Uint8Array` (только для тестов и примера): explicit VR LE с «DICM», поля как в `DicomImage`, `transferSyntax?`, `rle?: boolean`.
- [ ] Тесты: читает имя/ID/модальность/размеры/пиксели 16 бит со знаком и без; implicit VR; RLE; многокадровый (frames=3 → пикселей rows×cols×3); PixelSpacing, а если нет — ImagerPixelSpacing; MONOCHROME1 → `monochrome1: true`; не DICOM → 'not-dicom'; JPEG 2000 → 'unsupported-compression'.
- [ ] Реализация на dicom-parser; RLE — свой декодер PackBits по сегментам.

### Task 3: Распаковка zip и раскладка
**Files:** Create `src/dicom/open.ts`, `src/dicom/group.ts`; Test `src/dicom/group.test.ts`, `src/dicom/open.test.ts`.
**Interfaces — Produces:**
- `type ShotKind = 'ct' | 'pa' | 'opg' | 'xray'`
- `interface Series { uid: string; kind: ShotKind; modality: string; studyDate: string; images: DicomImage[] }`
- `interface Patient { key: string; name: string; birthDate: string; series: Series[] }`
- `interface OpenResult { patients: Patient[]; failed: { fileName: string; reason: string }[] }`
- `openFiles(files: { name: string; bytes: Uint8Array }[]): OpenResult` — zip распаковывается (fflate `unzipSync`), вложенные папки обходятся.
- `groupImages(images: DicomImage[]): Patient[]` — пациент по PatientID, без него по имени + дате рождения; серия по SeriesInstanceUID; вид: CT или ≥ 20 слоёв одного размера → 'ct', IO → 'pa', PX → 'opg', иначе 'xray'. Серии в пациенте — новые сверху.
- [ ] Тесты: zip с КТ (25 слоёв), прицельным, мусорным файлом → 1 пациент, 2 серии, мусор в `failed` не попадает (тихо); JPEG 2000 попадает в `failed` с русской причиной; пустой zip → пациентов 0.

### Task 4: Объём КТ
**Files:** Create `src/dicom/volume.ts`; Test `src/dicom/volume.test.ts`.
**Interfaces — Produces:**
- `interface Volume { nx: number; ny: number; nz: number; spacing: [number, number, number]; data: Int16Array; lo: number; hi: number }` — data в HU (raw × slope + intercept), индекс `x + y*nx + z*nx*ny`, z снизу вверх по оси пациента; lo/hi — 1-й и 99,5-й процентили (для окна по умолчанию).
- `buildVolume(series: Series): Volume`
- [ ] Тесты: перемешанные слои сортируются по проекции положения на нормаль; шаг по z — медиана разностей; без положения — по InstanceNumber и SliceThickness; многокадровый файл → nz = frames; slope 2 / intercept −1000 применяются.

### Task 5: Простой экран и вымышленный пример
**Files:** Create `src/app/App.tsx`, `src/screens/Patients.tsx`, `src/screens/Viewer.tsx`, `src/view/slice.ts`, `src/dev/fakeJaw.ts`.
- [ ] «Пациенты»: кнопка «+ Открыть снимки» (input file, multiple, .zip и .dcm), строка прогресса, список пациентов с видами снимков, «не удалось открыть: N» с причинами.
- [ ] Просмотр: для КТ — срез сверху с ползунком слоя; для рентгена — снимок целиком (MONOCHROME1 инвертируется). `renderSlice(vol, z, lo, hi): ImageData`, `renderXray(img, lo, hi): ImageData` в `src/view/slice.ts`.
- [ ] Кнопка «Пример (вымышленный)» только при `npm run dev`: челюсть из макета → `makeDicom` → zip → `openFiles`.
- [ ] Проверка в браузере, коммит.
