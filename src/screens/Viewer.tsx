import { useMemo, useState } from 'preact/hooks';
import type { Patient, Series } from '../dicom/group';
import { KIND_TEXT } from '../dicom/group';
import { buildVolume } from '../dicom/volume';
import { GrayCanvas } from '../ui/GrayCanvas';
import { adjustWindow, windowGray, xrayValues } from '../view/gray';
import { fmtDate } from './Patients';
import { CtViewer, type CtTab } from './Ct';

export function ViewerScreen(props: { patient: Patient; series: Series; onBack: () => void }) {
  const s = props.series;
  const [tab, setTab] = useState<CtTab>('slices');
  const ct = s.kind === 'ct';
  return (
    <div class={'screen' + (ct ? ' with-tabs' : '')}>
      <div class="bar">
        <button class="back" onClick={props.onBack}>‹</button>
        <div class="who"><b>{props.patient.name}</b><span>{KIND_TEXT[s.kind]} · {fmtDate(s.studyDate)}</span></div>
      </div>
      {ct ? <CtSeries series={s} tab={tab} /> : <Xray series={s} />}
      {ct && (
        <nav class="tabs">
          {([['slices', '▦', 'Срезы'], ['3d', '◆', '3D'], ['pano', '◠', 'Панорама']] as const).map(([k, i, t]) => (
            <button class={tab === k ? 'on' : ''} onClick={() => setTab(k)}><i>{i}</i>{t}</button>
          ))}
        </nav>
      )}
    </div>
  );
}

function CtSeries({ series, tab }: { series: Series; tab: CtTab }) {
  const vol = useMemo(() => buildVolume(series), [series]);
  return <CtViewer vol={vol} tab={tab} />;
}

function Xray({ series }: { series: Series }) {
  const img = series.images[0]!;
  const x = useMemo(() => xrayValues(img), [img]);
  const [b, setB] = useState(0), [c, setC] = useState(0);
  const rgba = useMemo(() => { const [lo, hi] = adjustWindow(x.lo, x.hi, b, c); return windowGray(x.values, lo, hi, img.monochrome1); }, [x, b, c]);
  const ps = img.pixelSpacing;
  return (
    <>
      <div class="view"><GrayCanvas w={img.cols} h={img.rows} rgba={rgba} aspect={ps ? (img.cols * ps[1]) / (img.rows * ps[0]) : undefined} class="fit" /></div>
      <div class="slider">Яркость <input type="range" min={-50} max={50} value={b} onInput={(e) => setB(+(e.currentTarget as HTMLInputElement).value)} /></div>
      <div class="slider">Контраст <input type="range" min={-50} max={80} value={c} onInput={(e) => setC(+(e.currentTarget as HTMLInputElement).value)} /></div>
      <div class="row2"><button class="btn" onClick={() => { setB(0); setC(0); }}>Сбросить</button></div>
      <div class="small dim">{img.cols}×{img.rows}{ps ? `, пиксель ${ps[1].toFixed(3)} мм` : ', размер пикселя в файле не указан'}</div>
    </>
  );
}
