import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Zoom } from '../view/zoom';

/**
 * «Снимок экрана»: картинка того, что сейчас видно (с увеличением, линиями и подписями).
 * На iPhone сохраняется через меню «Поделиться» → «Сохранить изображение» (попадает в «Фото»):
 * веб-приложению iPhone не даёт положить картинку в «Фото» без этого меню.
 */

/** Сторона картинки: по экрану, но не меньше 1600 и не больше 2400 точек по длинной стороне. */
function outSize(cssW: number, cssH: number): [number, number] {
  const long = Math.max(cssW, cssH);
  const k = Math.min(2400, Math.max(1600, long * (window.devicePixelRatio || 1))) / long;
  return [Math.round(cssW * k), Math.round(cssH * k)];
}

const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('toBlob'))), 'image/png'));

function loadImg(src: string) {
  return new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
}

/**
 * Копия рисунка в точках экрана. На экране рисунок в долях картинки (viewBox с увеличением) и линии
 * «не растягиваются» (vector-effect), но в картинке-файле браузеры это не соблюдают — пересчитываем координаты сами.
 */
function flatSvg(svg: SVGSVGElement, w: number, h: number): SVGSVGElement {
  const [vx, vy, vw, vh] = (svg.getAttribute('viewBox') ?? '0 0 1 1').split(/[\s,]+/).map(Number) as [number, number, number, number];
  const X = (v: string | null) => String(((Number(v) - vx) / vw) * w);
  const Y = (v: string | null) => String(((Number(v) - vy) / vh) * h);
  const s = svg.cloneNode(true) as SVGSVGElement;
  s.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  s.setAttribute('viewBox', `0 0 ${w} ${h}`);
  s.setAttribute('width', String(w));
  s.setAttribute('height', String(h));
  s.removeAttribute('preserveAspectRatio');
  s.querySelectorAll('line').forEach((l) => {
    for (const a of ['x1', 'x2']) l.setAttribute(a, X(l.getAttribute(a)));
    for (const a of ['y1', 'y2']) l.setAttribute(a, Y(l.getAttribute(a)));
  });
  s.querySelectorAll('polyline').forEach((p) => {
    const xy = (p.getAttribute('points') ?? '').trim().split(/[\s,]+/);
    const out: string[] = [];
    for (let i = 0; i + 1 < xy.length; i += 2) out.push(X(xy[i]!) + ',' + Y(xy[i + 1]!));
    p.setAttribute('points', out.join(' '));
  });
  s.querySelectorAll('[vector-effect]').forEach((e) => e.removeAttribute('vector-effect'));
  return s;
}

/** Подпись в углу: белый текст на тёмной плашке. */
function tag(g: CanvasRenderingContext2D, text: string, x: number, y: number, s: number, align: 'left' | 'right') {
  g.font = `600 ${Math.round(13 * s)}px Onest, system-ui, sans-serif`;
  const w = g.measureText(text).width, p = 8 * s, h = 22 * s;
  const left = align === 'left' ? x : x - w - 2 * p;
  g.fillStyle = 'rgba(0,0,0,.55)';
  g.beginPath();
  g.roundRect(left, y, w + 2 * p, h, h / 2);
  g.fill();
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.fillText(text, left + p, y + h / 2);
}

/** Картинка рамки с увеличением: видимая часть снимка, рисунок поверх (SVG) и подписи. */
export async function captureFrame(o: {
  frame: HTMLElement;
  image: HTMLCanvasElement;
  zoom: Zoom;
  svg: SVGSVGElement | null;
  label?: string;
  labelR?: string;
  caption?: string;
}): Promise<Blob> {
  const r = o.frame.getBoundingClientRect();
  const [W, H] = outSize(r.width, r.height);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const { k, ox, oy } = o.zoom, iw = o.image.width, ih = o.image.height;
  g.imageSmoothingQuality = 'high';
  g.drawImage(o.image, (-ox / k) * iw, (-oy / k) * ih, iw / k, ih / k, 0, 0, W, H);
  if (o.svg) {
    // рисунок поверх рисуется в размере рамки на экране и растягивается — линии той же толщины, что видно
    const s = flatSvg(o.svg, r.width, r.height);
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(s));
    g.drawImage(await loadImg(url), 0, 0, W, H);
  }
  const sc = W / r.width;
  if (o.label) tag(g, o.label, 10 * sc, 8 * sc, sc, 'left');
  if (o.labelR) tag(g, o.labelR, W - 10 * sc, 8 * sc, sc, 'right');
  if (o.caption) tag(g, o.caption, 10 * sc, H - 30 * sc, sc, 'left');
  return toBlob(c);
}

/** Картинка с холста 3D (холст нужно нарисовать заново прямо перед этим). */
export const captureCanvas = toBlob;

function fileName() {
  const d = new Date(), p = (n: number) => String(n).padStart(2, '0');
  return `snimok-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
}

/** Окно с готовой картинкой и кнопкой «Сохранить в Фото». */
export function ShotSheet({ blob, onClose }: { blob: Blob; onClose: () => void }) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const [note, setNote] = useState('');
  const file = useMemo(() => new File([blob], fileName(), { type: 'image/png' }), [blob]);
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  const save = async () => {
    if (canShare) {
      try {
        await navigator.share({ files: [file] });
        onClose();
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setNote('Не получилось открыть меню. Нажмите и подержите картинку — «Добавить в Фото».');
      }
      return;
    }
    const a = document.createElement('a'); // на компьютере — просто скачать файл
    a.href = url; a.download = file.name; a.click();
    onClose();
  };
  return (
    <div class="sheet-bg" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="sheet shot-sheet">
        <b class="sheet-t">Снимок экрана</b>
        <img class="shot-img" src={url} alt="Снимок экрана" />
        <div class="sheet-x">{note || (canShare ? 'В меню выберите «Сохранить изображение» — картинка появится в «Фото».' : 'Картинка сохранится в «Загрузки».')}</div>
        <button class="btn green" onClick={save}>{canShare ? 'Сохранить в Фото' : 'Сохранить'}</button>
        <button class="btn btn-close" onClick={onClose}>Закрыть</button>
      </div>
    </div>
  );
}

/** Кнопка 📷 и окно: take() собирает картинку. */
export function ShotButton({ take }: { take: () => Promise<Blob> }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        class="pv-btn shot"
        aria-label="Снимок экрана"
        disabled={busy}
        onClick={async (e) => {
          e.stopPropagation();
          setBusy(true);
          try { setBlob(await take()); } catch (err) { console.error(err); } finally { setBusy(false); }
        }}
      >
        {busy ? '…' : '📷'}
      </button>
      {blob && <ShotSheet blob={blob} onClose={() => setBlob(null)} />}
    </>
  );
}
