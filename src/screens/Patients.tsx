import { useMemo } from 'preact/hooks';
import type { Patient, Series } from '../dicom/group';
import { KIND_TEXT } from '../dicom/group';
import type { OpenProgress, OpenResult } from '../dicom/open';
import { GrayCanvas } from '../ui/GrayCanvas';
import { autoWindow, windowGray, xrayValues } from '../view/gray';

export const fmtDate = (d: string) => (d.length === 8 ? `${d.slice(6)}.${d.slice(4, 6)}.${d.slice(0, 4)}` : '');
const shortName = (n: string) => { const [f, ...rest] = n.split(' '); return [f, ...rest.map((r) => r[0] + '.')].join(' '); };
const mb = (n: number) => Math.round(n / 1048576);

function summary(p: Patient): string {
  const count = (k: string) => p.series.filter((s) => s.kind === k).length;
  const parts: string[] = [];
  if (count('ct')) parts.push(count('ct') > 1 ? `КТ ×${count('ct')}` : 'КТ');
  const pa = count('pa');
  if (pa) parts.push(pa === 1 ? '1 прицельный' : `${pa} прицельных`);
  if (count('opg')) parts.push('ОПТГ');
  if (count('xray')) parts.push(`рентген ×${count('xray')}`);
  return parts.join(' · ');
}

/** Маленькая картинка снимка: середина КТ или сам рентген. */
export function Thumb({ s }: { s: Series }) {
  const t = useMemo(() => {
    let img = s.images[0]!;
    let frame = 0;
    if (s.kind === 'ct') {
      const all = s.images.flatMap((i) => Array.from({ length: i.frames }, (_, f) => [i, f] as const));
      const mid = all[Math.floor(all.length * 0.45)]!;
      img = mid[0]; frame = mid[1];
      const n = img.rows * img.cols, v = img.pixels.subarray(frame * n, frame * n + n);
      const [lo, hi] = autoWindow(v, 0.3, 0.999);
      return { w: img.cols, h: img.rows, rgba: windowGray(v, lo, hi) };
    }
    const x = xrayValues(img);
    return { w: img.cols, h: img.rows, rgba: windowGray(x.values, x.lo, x.hi, img.monochrome1) };
  }, [s]);
  return <div class="thumb"><GrayCanvas {...t} class="fit" /></div>;
}

export function PatientsScreen(props: {
  patients: Patient[];
  busy: OpenProgress | null;
  last: OpenResult | null;
  onOpen: (files: { name: string; blob: Blob }[]) => void;
  onDemo?: () => void;
  onPick: (p: Patient) => void;
}) {
  const pick = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []).map((f) => ({ name: f.name, blob: f as Blob }));
    input.value = '';
    if (files.length) props.onOpen(files);
  };
  const { busy, last } = props;
  return (
    <div class="screen">
      <div class="bar"><h2>Пациенты</h2></div>
      <label class="btn green">
        + Открыть снимки
        <input type="file" multiple hidden onChange={pick} disabled={!!busy} />
      </label>
      <div class="hint">Архив .zip или файлы DICOM из почты, Telegram или «Файлов»</div>
      {props.onDemo && !busy && <button class="btn ghost" onClick={props.onDemo}>Пример (вымышленный)</button>}
      {busy && (
        <div class="prog">
          <b>Открываю снимки…</b>
          <div class="track"><div class="fill" style={{ width: `${Math.round((100 * busy.bytesRead) / Math.max(1, busy.totalBytes))}%` }} /></div>
          <span>Прочитано {mb(busy.bytesRead)} из {mb(busy.totalBytes)} МБ · файлов: {busy.images} · не закрывайте приложение</span>
        </div>
      )}
      {last && !busy && last.patients.length === 0 && last.failed.length === 0 && (
        <div class="warnbox">В выбранном не нашлось снимков DICOM.</div>
      )}
      {last && !busy && last.failed.length > 0 && (
        <details class="warnbox">
          <summary>Не удалось открыть: {last.failed.length}</summary>
          {last.failed.slice(0, 20).map((f) => <div class="small">{f.fileName} — {f.reason}</div>)}
        </details>
      )}
      {props.patients.map((p) => (
        <button class="card" onClick={() => props.onPick(p)}>
          <Thumb s={p.series[0]!} />
          <div class="t"><b>{shortName(p.name)}</b><span>{summary(p)}</span><span>последний снимок {fmtDate(p.series[0]!.studyDate)}</span></div>
          <div class="arr">›</div>
        </button>
      ))}
      {props.patients.length > 0 && <div class="foot">Снимки только на этом телефоне</div>}
    </div>
  );
}

export function FolderScreen(props: { patient: Patient; onBack: () => void; onPick: (s: Series) => void }) {
  const p = props.patient;
  const ct = p.series.filter((s) => s.kind === 'ct'), xr = p.series.filter((s) => s.kind !== 'ct');
  return (
    <div class="screen">
      <div class="bar"><button class="back" onClick={props.onBack}>‹</button><div class="who"><b>{p.name}</b><span>{p.series.length} сним.{p.birthDate ? ' · род. ' + fmtDate(p.birthDate) : ''}</span></div></div>
      {ct.length > 0 && <div class="sec">КТ</div>}
      {ct.map((s) => {
        const slices = s.images.reduce((n, i) => n + i.frames, 0);
        return (
          <button class="card" onClick={() => props.onPick(s)}>
            <Thumb s={s} />
            <div class="t"><b>КТ</b><span>{fmtDate(s.studyDate)} · {slices} слоёв</span></div>
            <div class="arr">›</div>
          </button>
        );
      })}
      {xr.length > 0 && <div class="sec">Рентген</div>}
      <div class="grid">
        {xr.map((s) => (
          <button class={'shot' + (s.kind === 'opg' ? ' wide' : '')} onClick={() => props.onPick(s)}>
            <Thumb s={s} />
            <b>{KIND_TEXT[s.kind]}</b><span>{fmtDate(s.studyDate)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
