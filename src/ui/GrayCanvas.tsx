import { useEffect, useRef } from 'preact/hooks';

/** Холст с серой картинкой w×h; aspect — ширина/высота в миллиметрах (пиксели бывают не квадратные). */
export function GrayCanvas(props: { w: number; h: number; rgba: Uint8ClampedArray; aspect?: number; class?: string; onPoint?: (x: number, y: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    if (c.width !== props.w) c.width = props.w;
    if (c.height !== props.h) c.height = props.h;
    c.getContext('2d')!.putImageData(new ImageData(props.rgba, props.w, props.h), 0, 0);
  }, [props.rgba, props.w, props.h]);
  return (
    <canvas
      ref={ref}
      class={props.class}
      style={{ aspectRatio: String(props.aspect ?? props.w / props.h) }}
      onPointerDown={props.onPoint && ((e) => {
        const r = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
        props.onPoint!((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      })}
    />
  );
}
