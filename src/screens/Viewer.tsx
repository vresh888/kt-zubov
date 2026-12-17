import { useMemo, useState } from 'preact/hooks';
import type { Patient, Series } from '../dicom/group';
import { KIND_TEXT } from '../dicom/group';
import { buildVolume } from '../dicom/volume';
import { GrayCanvas } from '../ui/GrayCanvas';
import { adjustWindow, axial, windowGray, xrayValues } from '../view/gray';
import { fmtDate } from './Patients';

export function ViewerScreen(props: { patient: Patient; series: Series; onBack: () => void }) {
  const s = props.series;
  return (
    <div class="screen">
      <div class="bar">
        <button class="back" onClick={props.onBack}>‹</button>
        <div class="who"><b>{props.patient.name}</b><span>{KIND_TEXT[s.kind]} · {fmtDate(s.studyDate)}</span></div>
      </div>
      {s.kind === 'ct' ? <CtSlices series={s} /> : <Xray series={s} />}
    </div>
  );
}

function CtSlices({ series }: { series: Series }) {
  const vol = useMemo(() => buildVolume(series), [series]);
  const [z, setZ] = useState(() => Math.floor(vol.nz * 0.45));
  // окно «кость»: нижняя граница выше мягких тканей
  const lo = vol.lo + (vol.hi - vol.lo) * 0.3, hi = vol.hi;
  const rgba = useMemo(() => windowGray(axial(vol, z), lo, hi), [vol, z]);
  return (
    <>
      <div class="view"><GrayCanvas w={vol.nx} h={vol.ny} rgba={rgba} aspect={(vol.nx * vol.spacing[0]) / (vol.ny * vol.spacing[1])} class="fit" /><div class="lbl">Сверху</div><div class="lbl r">слой {z + 1} из {vol.nz}</div></div>
      <div class="slider">Ниже <input type="range" min={0} max={vol.nz - 1} value={z} onInput={(e) => setZ(+(e.currentTarget as HTMLInputElement).value)} /> Выше</div>
      <div class="small dim">{vol.nx}×{vol.ny}×{vol.nz}, шаг {vol.spacing.map((v) => v.toFixed(2)).join(' × ')} мм</div>
    </>
  );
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
