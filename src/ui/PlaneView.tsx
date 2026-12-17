import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import type { Plane } from '../view/mpr';
import { windowGray } from '../view/gray';
import { GrayCanvas } from './GrayCanvas';

/**
 * Картинка среза в правильных пропорциях (по миллиметрам). Поверх — рисунок в SVG
 * в координатах 0…1 (линии перекрестия, дуга), тап сообщает точку в долях 0…1.
 */
export function PlaneView(props: { plane: Plane; lo: number; hi: number; label?: string; labelR?: string; onPoint?: (x: number, y: number) => void; children?: ComponentChildren }) {
  const { plane: p } = props;
  const rgba = useMemo(() => windowGray(p.values, props.lo, props.hi), [p, props.lo, props.hi]);
  return (
    <div class="view pv-wrap">
      <div class="pv" style={{ aspectRatio: `${p.mmW} / ${p.mmH}`, width: `min(100%, calc(62vh * ${p.mmW / p.mmH}))` }}>
        <GrayCanvas w={p.w} h={p.h} rgba={rgba} class="fill" onPoint={props.onPoint} />
        {props.children && <svg class="over" viewBox="0 0 1 1" preserveAspectRatio="none">{props.children}</svg>}
      </div>
      {props.label && <div class="lbl">{props.label}</div>}
      {props.labelR && <div class="lbl r">{props.labelR}</div>}
    </div>
  );
}

export const HLine = ({ y, color }: { y: number; color: string }) => <line x1={0} x2={1} y1={y} y2={y} stroke={color} stroke-width={1.5} vector-effect="non-scaling-stroke" />;
export const VLine = ({ x, color }: { x: number; color: string }) => <line y1={0} y2={1} x1={x} x2={x} stroke={color} stroke-width={1.5} vector-effect="non-scaling-stroke" />;
