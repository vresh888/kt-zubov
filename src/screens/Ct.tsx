import { useMemo, useState } from 'preact/hooks';
import type { Volume } from '../dicom/volume';
import { axialPlane, coronal, sagittal } from '../view/mpr';
import { archLength, archPoints, crossSection, fitArch, panorama } from '../view/arch';
import { prepare3d } from '../view/volume3d';
import { OBLIQUE, FRONT, type Camera } from '../view/render3d';
import { HLine, PlaneView, VLine } from '../ui/PlaneView';
import { View3D } from '../ui/View3D';

const AX = '#4aa3ff', CO = '#3ccf7a', SA = '#ffb547';
type Win = 'bone' | 'teeth' | 'soft';
const WIN_TEXT: Record<Win, string> = { bone: 'Кость', teeth: 'Зубы', soft: 'Мягкие ткани' };
function windowOf(v: Volume, w: Win): [number, number] {
  const r = v.hi - v.lo;
  if (w === 'teeth') return [v.lo + 0.55 * r, v.hi + 0.05 * r];
  if (w === 'soft') return [v.lo, v.lo + 0.5 * r];
  return [v.lo + 0.3 * r, v.hi];
}

export type CtTab = 'slices' | '3d' | 'pano';

export function CtViewer({ vol, tab }: { vol: Volume; tab: CtTab }) {
  if (tab === '3d') return <Ct3D vol={vol} />;
  if (tab === 'pano') return <CtPanorama vol={vol} />;
  return <CtSlices vol={vol} />;
}

function CtSlices({ vol }: { vol: Volume }) {
  const [x, setX] = useState(Math.floor(vol.nx * 0.36));
  const [y, setY] = useState(Math.floor(vol.ny * 0.4));
  const [z, setZ] = useState(Math.floor(vol.nz * 0.45));
  const [win, setWin] = useState<Win>('bone');
  const [lo, hi] = windowOf(vol, win);
  const ax = axialPlane(vol, z);
  const co = useMemo(() => coronal(vol, y), [vol, y]);
  const sa = useMemo(() => sagittal(vol, x), [vol, x]);
  const fx = (x + 0.5) / vol.nx, fy = (y + 0.5) / vol.ny, fz = 1 - (z + 0.5) / vol.nz;
  const clampI = (f: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(f * n)));
  return (
    <>
      <PlaneView plane={ax} lo={lo} hi={hi} label="● Сверху" labelR={`слой ${z + 1} из ${vol.nz}`} onPoint={(a, b) => { setX(clampI(a, vol.nx)); setY(clampI(b, vol.ny)); }}>
        <HLine y={fy} color={CO} /><VLine x={fx} color={SA} />
      </PlaneView>
      <div class="slider">Ниже <input type="range" min={0} max={vol.nz - 1} value={z} onInput={(e) => setZ(+(e.currentTarget as HTMLInputElement).value)} /> Выше</div>
      <div class="two">
        <PlaneView plane={co} lo={lo} hi={hi} label="Спереди" onPoint={(a, b) => { setX(clampI(a, vol.nx)); setZ(vol.nz - 1 - clampI(b, vol.nz)); }}>
          <HLine y={fz} color={AX} /><VLine x={fx} color={SA} />
        </PlaneView>
        <PlaneView plane={sa} lo={lo} hi={hi} label="Сбоку" onPoint={(a, b) => { setY(clampI(a, vol.ny)); setZ(vol.nz - 1 - clampI(b, vol.nz)); }}>
          <HLine y={fz} color={AX} /><VLine x={fy} color={CO} />
        </PlaneView>
      </div>
      <div class="chips">{(['bone', 'teeth', 'soft'] as Win[]).map((w) => <button class={'chip' + (w === win ? ' on' : '')} onClick={() => setWin(w)}>{WIN_TEXT[w]}</button>)}</div>
      <div class="small dim">Нажмите на срез — два других покажут это место. Слева на снимке — правая сторона пациента.</div>
    </>
  );
}

function CtPanorama({ vol }: { vol: Volume }) {
  const arch = useMemo(() => fitArch(vol), [vol]);
  const pano = useMemo(() => panorama(vol, arch), [vol, arch]);
  const len = useMemo(() => archLength(arch), [arch]);
  const [s, setS] = useState(len * 0.75);
  const [lo, hi] = windowOf(vol, 'bone');
  const offs = [-3, 0, 3];
  const cuts = useMemo(() => offs.map((o) => crossSection(vol, arch, Math.max(0, Math.min(len, s + o)), 12)), [vol, arch, s]);
  const top = axialPlane(vol, arch.z);
  const pts = useMemo(() => archPoints(arch, 1), [arch]);
  const W = vol.nx * vol.spacing[0], H = vol.ny * vol.spacing[1];
  const here = pts.reduce((b, p) => (Math.abs(p.s - s) < Math.abs(b.s - s) ? p : b), pts[0]!);
  return (
    <>
      <PlaneView plane={pano} lo={lo} hi={hi} label="Панорама" labelR="прав. ← → лев." onPoint={(a) => setS(Math.max(0, Math.min(len, a * pano.mmW)))}>
        {offs.map((o, i) => <VLine x={(s + o) / pano.mmW} color={i === 1 ? CO : 'rgba(60,207,122,.5)'} />)}
      </PlaneView>
      <div class="sec">Поперечные срезы · нажмите на панораму</div>
      <div class="cuts">{cuts.map((c, i) => <PlaneView plane={c} lo={lo} hi={hi} label={offs[i] === 0 ? '0' : (offs[i]! > 0 ? '+' : '−') + Math.abs(offs[i]!) + ' мм'} />)}</div>
      <div class="small dim">На поперечном срезе слева — язык, справа — щека.</div>
      <div class="sec">Линия дуги</div>
      <PlaneView plane={top} lo={lo} hi={hi}>
        <polyline points={pts.map((p) => `${p.x / W},${p.y / H}`).join(' ')} fill="none" stroke={CO} stroke-width={2} vector-effect="non-scaling-stroke" />
        <line x1={(here.x - here.nx * 12) / W} y1={(here.y - here.ny * 12) / H} x2={(here.x + here.nx * 12) / W} y2={(here.y + here.ny * 12) / H} stroke={SA} stroke-width={2} vector-effect="non-scaling-stroke" />
      </PlaneView>
      <div class="small dim">Линию приложение ставит само по зубам. Поправить её пальцем можно будет в следующей версии.</div>
    </>
  );
}

const ISO = { bone: 0.45, teeth: 0.8 };

function Ct3D({ vol }: { vol: Volume }) {
  const v3 = useMemo(() => prepare3d(vol), [vol]);
  const [iso, setIso] = useState(ISO.bone);
  const [cam, setCam] = useState<Camera>(OBLIQUE);
  const [show, setShow] = useState(false);
  const mode = Math.abs(iso - ISO.teeth) < Math.abs(iso - ISO.bone) ? 'teeth' : 'bone';
  const view = <View3D vol={v3} iso={iso} camera={cam} onCamera={setCam} class="fill" />;
  if (show)
    return (
      <div class="show-patient">
        <div class="v3">{view}</div>
        <button class="btn" onClick={() => setShow(false)}>Готово</button>
      </div>
    );
  return (
    <>
      <div class="view v3">{view}<div class="lbl">Крутите пальцем</div></div>
      <div class="seg">
        <button class={mode === 'bone' ? 'on' : ''} onClick={() => setIso(ISO.bone)}>Кость и зубы</button>
        <button class={mode === 'teeth' ? 'on' : ''} onClick={() => setIso(ISO.teeth)}>Только зубы</button>
      </div>
      <div class="slider">Порог <input type="range" min={15} max={95} value={Math.round(iso * 100)} onInput={(e) => setIso(+(e.currentTarget as HTMLInputElement).value / 100)} /></div>
      <div class="row2"><button class="btn" onClick={() => setCam(FRONT)}>Вид спереди</button><button class="btn navy" onClick={() => setShow(true)}>Показать пациенту</button></div>
      <div class="small dim">Один палец — повернуть, два — приблизить. «Порог» — если на снимке видно лишнее или не хватает кости.</div>
    </>
  );
}
