# Срезы, панорама, 3D — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Экран КТ с вкладками «Срезы», «3D», «Панорама» по макету (`prototype/mockup.html`, экраны 3–5).

**Architecture:** Расчёты картинок — чистые функции в `src/view/` с тестами на маленьких объёмах; 3D — WebGL2 (поиск поверхности лучом, как в макете) по уменьшенной копии объёма.

**Tech Stack:** TypeScript, Preact, WebGL2.

**Spec:** `docs/superpowers/specs/2026-12-17-ct-viewer-design.md`, `CLAUDE.md`.

## Global Constraints
- Всё на телефоне. Объём КТ больше 80 млн вокселей уменьшается при сборке (иначе iPhone не хватит памяти); копия для 3D — не больше 192 по длинной стороне.
- Ориентация: на срезе сверху спереди пациента — вверху, правая сторона пациента — слева (как принято в рентгенологии); на панораме правая сторона пациента — слева.

## Review Focus
- Пиксели не квадратные или шаг слоёв не равен пикселю — пропорции срезов по миллиметрам, не по пикселям.
- Большая КТ (500 слоёв 800×800) — уменьшается, а не роняет вкладку.
- Линия дуги на КТ, где кроме зубов видны позвоночник и череп, — строится по самым плотным точкам (зубы), выбросы отбрасываются.
- Телефон без WebGL2 — вместо 3D понятная надпись, срезы и панорама работают.
- Двойной палец на 3D — приближение, а не поворот.

---

### Task 1: Срезы
**Files:** Create `src/view/mpr.ts`, test `src/view/mpr.test.ts`; modify `src/dicom/volume.ts` (уменьшение больших объёмов).
- `coronal(v: Volume, y: number): Plane`, `sagittal(v: Volume, x: number): Plane`, `axialPlane(v, z): Plane`; `interface Plane { w: number; h: number; values: Int16Array | Float32Array; mmW: number; mmH: number }`. У «спереди» и «сбоку» верхняя строка — верх пациента.
- `buildVolume(series, maxVoxels = 80_000_000)` — если больше, усреднение 2×2×2 (шаг ×2).
- [ ] Тесты: значения и размеры срезов; mmW/mmH по шагу; большой объём уменьшается вдвое по каждой оси.

### Task 2: Панорама
**Files:** Create `src/view/arch.ts`, test `src/view/arch.test.ts`.
- `interface Arch { a: number; b: number; c: number; x0: number; x1: number }` — дуга y = a + b·x + c·x² в мм.
- `fitArch(v: Volume): Arch` — проекция сверху по максимуму, точки плотнее 99-го процентиля проекции, МНК, дважды отбросить точки дальше 2,5 σ.
- `archPoints(arch, step)` → точки с нормалью и длиной вдоль дуги; `panorama(v, arch, slabMm = 12)`: Plane; `crossSection(v, arch, sMm, halfMm = 15)`: Plane.
- [ ] Тесты: на объёме с яркой параболой и ярким «позвоночником» коэффициенты близки к настоящим; ширина панорамы ≈ длина дуги / шаг; поперечный срез через яркую стенку дуги — максимум в середине.

### Task 3: 3D
**Files:** Create `src/view/volume3d.ts` (уменьшение, перевод в 0–255, сглаживание; тест `volume3d.test.ts`), `src/view/render3d.ts` (WebGL2), `src/ui/View3D.tsx`.
- `prepare3d(v: Volume, max = 192): { data: Uint8Array; nx; ny; nz; box: [number, number, number] }`.
- Пороги «Кость и зубы» 0,45, «Только зубы» 0,68 (доли окна lo…hi) + ползунок «Порог». Один палец — поворот, два — приближение, «Вид спереди», «Показать пациенту» / «Готово».

### Task 4: Экран КТ
**Files:** Modify `src/screens/Viewer.tsx`; create `src/screens/CtSlices.tsx`, `src/screens/CtPanorama.tsx`.
- Вкладки внизу: Срезы · 3D · Панорама. Срезы: сверху крупно, спереди и сбоку, линии-перекрестия, тап ставит точку, ползунок слоя, контраст «Кость / Зубы / Мягкие ткани». Панорама: тап — три поперечных среза (−3, 0, +3 мм) и вид сверху с дугой.
- [ ] Проверка в браузере на вымышленном примере, коммит.
