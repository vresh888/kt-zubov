import { useEffect, useRef, useState } from 'preact/hooks';
import { FRONT, Renderer3d, type Camera } from '../view/render3d';
import type { Volume3d } from '../view/volume3d';
import { captureCanvas } from './Shot';

/** 3D-модель: один палец — повернуть, два — приблизить, колесо мыши — приблизить. */
export function View3D(props: {
  vol: Volume3d;
  iso: number;
  camera: Camera;
  onCamera: (c: Camera) => void;
  class?: string;
  /** сюда кладётся функция «снимок экрана» */
  snap?: { current: (() => Promise<Blob>) | null };
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const r3 = useRef<Renderer3d | null>(null);
  const [failed, setFailed] = useState(false);
  const cam = useRef(props.camera);
  cam.current = props.camera;
  const iso = useRef(props.iso);
  iso.current = props.iso;
  const frame = useRef(0);
  const redraw = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => r3.current?.draw(cam.current, iso.current));
  };

  useEffect(() => {
    try {
      r3.current = Renderer3d.create(ref.current!, props.vol);
    } catch (e) {
      console.error(e);
      r3.current = null;
    }
    if (!r3.current) setFailed(true);
    else redraw();
    const ro = new ResizeObserver(redraw);
    ro.observe(ref.current!);
    return () => { ro.disconnect(); r3.current?.dispose(); r3.current = null; };
  }, [props.vol]);
  useEffect(redraw, [props.iso, props.camera]);
  if (props.snap)
    props.snap.current = () => {
      // холст WebGL после показа очищается: рисуем заново и сразу забираем картинку
      if (!r3.current || !ref.current) return Promise.reject(new Error('no 3d'));
      r3.current.draw(cam.current, iso.current);
      return captureCanvas(ref.current);
    };

  const pts = useRef(new Map<number, { x: number; y: number }>());
  const set = (c: Camera) => { cam.current = c; props.onCamera(c); };
  const down = (e: PointerEvent) => { (e.currentTarget as Element).setPointerCapture(e.pointerId); pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
  const move = (e: PointerEvent) => {
    const p = pts.current;
    const prev = p.get(e.pointerId);
    if (!prev) return;
    if (p.size === 1) {
      const c = cam.current;
      set({ ...c, yaw: c.yaw - (e.clientX - prev.x) * 0.01, pitch: Math.max(-1.5, Math.min(1.5, c.pitch + (e.clientY - prev.y) * 0.01)) });
    } else if (p.size === 2) {
      const other = [...p.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (d0 > 0 && d1 > 0) zoom(d0 / d1);
    }
    p.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: PointerEvent) => pts.current.delete(e.pointerId);
  const zoom = (k: number) => set({ ...cam.current, dist: Math.max(0.9, Math.min(4, cam.current.dist * k)) });

  if (failed) return <div class="view3d-fail">На этом телефоне 3D не работает (нет WebGL2). Срезы и панорама доступны.</div>;
  return (
    <canvas
      ref={ref}
      class={props.class}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={(e) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.08 : 0.93); }}
    />
  );
}

export { FRONT };
