import type { ComponentChildren } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import type { Plane } from '../view/mpr';
import { windowGray } from '../view/gray';
import { NO_ZOOM, panBy, toImage, viewBoxOf, zoomAt, type Zoom } from '../view/zoom';
import { GrayCanvas } from './GrayCanvas';
import { captureFrame, ShotButton } from './Shot';

/**
 * Картинка среза в правильных пропорциях (по миллиметрам). Поверх — рисунок в SVG
 * в координатах картинки 0…1 (линии перекрестия, дуга).
 * Короткое нажатие сообщает точку картинки; два пальца — увеличить, один палец по увеличенной — сдвинуть,
 * двойное нажатие или «1:1» — обратно. Увеличение можно хранить снаружи (zoom/onZoom), чтобы оно не терялось.
 */
type Common = {
  label?: string;
  labelR?: string;
  onPoint?: (x: number, y: number) => void;
  zoom?: Zoom;
  onZoom?: (z: Zoom) => void;
  corner?: ComponentChildren;
  maxH?: string; // предел высоты, по умолчанию 62vh
  shot?: boolean; // кнопка 📷 «Снимок экрана»
  caption?: string; // подпись внизу на снимке экрана (например, длина канала)
  children?: ComponentChildren;
};

export function PlaneView(props: Common & { plane: Plane; lo: number; hi: number }) {
  const { plane: p, lo, hi, ...rest } = props;
  const rgba = useMemo(() => windowGray(p.values, lo, hi), [p, lo, hi]);
  return <ZoomImage {...rest} w={p.w} h={p.h} rgba={rgba} ratio={p.mmW / p.mmH} />;
}

/** Любая серая картинка (срез, рентген) с увеличением двумя пальцами. ratio — ширина к высоте в миллиметрах. */
export function ZoomImage(props: Common & { w: number; h: number; rgba: Uint8ClampedArray; ratio: number }) {
  const [own, setOwn] = useState<Zoom>(NO_ZOOM);
  const z = props.zoom ?? own;
  const zr = useRef(z);
  zr.current = z;
  const setZ = (n: Zoom) => { zr.current = n; (props.onZoom ?? setOwn)(n); };

  const frame = useRef<HTMLDivElement>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef({ sx: 0, sy: 0, moved: false, multi: false, lastTap: 0 });
  const frac = (x: number, y: number): [number, number] => {
    const r = frame.current!.getBoundingClientRect();
    return [(x - r.left) / r.width, (y - r.top) / r.height];
  };

  const down = (e: PointerEvent) => {
    frame.current!.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 1) Object.assign(g.current, { sx: e.clientX, sy: e.clientY, moved: false, multi: false });
    else g.current.multi = true;
  };
  const move = (e: PointerEvent) => {
    const m = pts.current, prev = m.get(e.pointerId);
    if (!prev) return;
    const r = frame.current!.getBoundingClientRect();
    if (Math.hypot(e.clientX - g.current.sx, e.clientY - g.current.sy) > 6) g.current.moved = true;
    if (m.size === 2) {
      const o = [...m.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(prev.x - o.x, prev.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      const [mx0, my0] = frac((prev.x + o.x) / 2, (prev.y + o.y) / 2), [mx1, my1] = frac((e.clientX + o.x) / 2, (e.clientY + o.y) / 2);
      let n = d0 > 0 ? zoomAt(zr.current, d1 / d0, mx0, my0) : zr.current;
      n = panBy(n, mx1 - mx0, my1 - my0);
      setZ(n);
    } else if (m.size === 1 && zr.current.k > 1 && g.current.moved) {
      setZ(panBy(zr.current, (e.clientX - prev.x) / r.width, (e.clientY - prev.y) / r.height));
    }
    m.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: PointerEvent) => {
    const had = pts.current.delete(e.pointerId);
    if (!had || pts.current.size > 0 || g.current.multi || g.current.moved) return;
    const now = e.timeStamp;
    if (zr.current.k > 1 && now - g.current.lastTap < 320) { setZ(NO_ZOOM); g.current.lastTap = 0; return; }
    g.current.lastTap = now;
    if (props.onPoint) {
      const [ix, iy] = toImage(zr.current, ...frac(e.clientX, e.clientY));
      props.onPoint(ix, iy);
    }
  };
  const cancel = (e: PointerEvent) => { pts.current.delete(e.pointerId); g.current.moved = true; };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    setZ(zoomAt(zr.current, e.deltaY > 0 ? 0.85 : 1.18, ...frac(e.clientX, e.clientY)));
  };

  const maxH = props.maxH ?? '62vh';
  return (
    <div class="view pv-wrap">
      <div
        ref={frame}
        class={'pv' + (z.k > 1 ? ' zoomed' : '')}
        style={{ aspectRatio: `${props.ratio}`, width: `min(100%, calc(${maxH} * ${props.ratio}))` }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onWheel={wheel}
      >
        <div class="pv-in" style={{ transform: `translate(${z.ox * 100}%, ${z.oy * 100}%) scale(${z.k})` }}>
          <GrayCanvas w={props.w} h={props.h} rgba={props.rgba} class="fill" />
        </div>
        {props.children && <svg class="over" viewBox={viewBoxOf(z)} preserveAspectRatio="none">{props.children}</svg>}
      </div>
      {props.label && <div class="lbl">{props.label}</div>}
      {props.labelR && <div class="lbl r">{props.labelR}</div>}
      <div class="pv-corner">
        {z.k > 1 && <button class="pv-btn" onClick={() => setZ(NO_ZOOM)}>1:1</button>}
        {props.shot && (
          <ShotButton
            take={() => captureFrame({
              frame: frame.current!,
              image: frame.current!.querySelector('canvas')!,
              svg: frame.current!.querySelector('svg'),
              zoom: zr.current,
              label: props.label,
              labelR: props.labelR,
              caption: props.caption,
            })}
          />
        )}
        {props.corner}
      </div>
    </div>
  );
}

export const HLine = ({ y, color }: { y: number; color: string }) => <line x1={0} x2={1} y1={y} y2={y} stroke={color} stroke-width={1.5} vector-effect="non-scaling-stroke" />;
export const VLine = ({ x, color }: { x: number; color: string }) => <line y1={0} y2={1} x1={x} x2={x} stroke={color} stroke-width={1.5} vector-effect="non-scaling-stroke" />;
