import { useEffect, useMemo, useState } from 'preact/hooks';
import { KIND_TEXT } from '../dicom/group';
import type { DicomImage } from '../dicom/types';
import { loadShot, type PatientMeta, type ShotData, type ShotMeta } from '../storage/shelf';
import { ZoomImage } from '../ui/PlaneView';
import { ConfirmDelete } from '../ui/Confirm';
import { adjustWindow, windowGray, xrayValues } from '../view/gray';
import { fmtDate, size } from './Patients';
import { CtViewer, type CtTab } from './Ct';

export function ViewerScreen(props: { patient: PatientMeta; shot: ShotMeta; onBack: () => void; onDelete: () => Promise<void> }) {
  const s = props.shot;
  const [tab, setTab] = useState<CtTab>('slices');
  const [data, setData] = useState<ShotData | null | 'missing'>(null);
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    setData(null);
    let live = true;
    loadShot(s.id).then((d) => live && setData(d ?? 'missing'), () => live && setData('missing'));
    return () => { live = false; };
  }, [s.id]);
  const ct = s.kind === 'ct';
  return (
    <div class={'screen' + (ct ? ' with-tabs' : '')}>
      <div class="bar">
        <button class="back" onClick={props.onBack}>‹</button>
        <div class="who"><b>{props.patient.name}</b><span>{KIND_TEXT[s.kind]} · {fmtDate(s.studyDate)}</span></div>
      </div>
      {data === null && <div class="view loading">Открываю снимок…</div>}
      {data === 'missing' && <div class="warnbox">Снимок не найден на телефоне. Откройте архив ещё раз.</div>}
      {data && data !== 'missing' && (data.kind === 'ct' ? <CtViewer vol={data.volume} tab={tab} /> : <Xray image={data.image} />)}
      <button class="btn del" onClick={() => setAsk(true)}>Удалить снимок</button>
      {ask && (
        <ConfirmDelete title="Удалить снимок?" onYes={props.onDelete} onNo={() => setAsk(false)}>
          {KIND_TEXT[s.kind]} от {fmtDate(s.studyDate) || 'неизвестной даты'}, {size(s.bytes)}. Вернуть можно, только открыв архив заново.
        </ConfirmDelete>
      )}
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

function Xray({ image: img }: { image: DicomImage }) {
  const x = useMemo(() => xrayValues(img), [img]);
  const [b, setB] = useState(0), [c, setC] = useState(0);
  const rgba = useMemo(() => { const [lo, hi] = adjustWindow(x.lo, x.hi, b, c); return windowGray(x.values, lo, hi, img.monochrome1); }, [x, b, c]);
  const ps = img.pixelSpacing;
  return (
    <>
      <ZoomImage w={img.cols} h={img.rows} rgba={rgba} ratio={ps ? (img.cols * ps[1]) / (img.rows * ps[0]) : img.cols / img.rows} maxH="66vh" />
      <div class="small dim">Два пальца — увеличить, одним пальцем двигать, двойное нажатие — обратно.</div>
      <div class="slider">Яркость <input type="range" min={-50} max={50} value={b} onInput={(e) => setB(+(e.currentTarget as HTMLInputElement).value)} /></div>
      <div class="slider">Контраст <input type="range" min={-50} max={80} value={c} onInput={(e) => setC(+(e.currentTarget as HTMLInputElement).value)} /></div>
      <div class="row2"><button class="btn" onClick={() => { setB(0); setC(0); }}>Сбросить</button></div>
      <div class="small dim">{img.cols}×{img.rows}{ps ? `, пиксель ${ps[1].toFixed(3)} мм` : ', размер пикселя в файле не указан'}</div>
    </>
  );
}
