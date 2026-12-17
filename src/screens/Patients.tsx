import { useEffect, useMemo, useState } from 'preact/hooks';
import { KIND_TEXT } from '../dicom/group';
import type { Busy, LastOpen } from '../app/App';
import { storageInfo, thumbRgba, type PatientMeta, type ShotMeta } from '../storage/shelf';
import { GrayCanvas } from '../ui/GrayCanvas';
import { ConfirmDelete } from '../ui/Confirm';

export const fmtDate = (d: string) => (d.length === 8 ? `${d.slice(6)}.${d.slice(4, 6)}.${d.slice(0, 4)}` : '');
const shortName = (n: string) => { const [f, ...rest] = n.split(' '); return [f, ...rest.map((r) => r[0] + '.')].join(' '); };
const mb = (n: number) => Math.round(n / 1048576);
export const size = (n: number) => (n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(1).replace('.', ',') + ' ГБ' : Math.max(1, mb(n)) + ' МБ');

function summary(p: PatientMeta): string {
  const count = (k: string) => p.shots.filter((s) => s.kind === k).length;
  const parts: string[] = [];
  if (count('ct')) parts.push(count('ct') > 1 ? `КТ ×${count('ct')}` : 'КТ');
  const pa = count('pa');
  if (pa) parts.push(pa === 1 ? '1 прицельный' : `${pa} прицельных`);
  if (count('opg')) parts.push('ОПТГ');
  if (count('xray')) parts.push(`рентген ×${count('xray')}`);
  return parts.join(' · ');
}

/** Маленькая картинка снимка (сохранена вместе со снимком). */
export function Thumb({ s }: { s: ShotMeta }) {
  const rgba = useMemo(() => thumbRgba(s.thumb), [s]);
  return <div class="thumb"><GrayCanvas w={s.thumb.w} h={s.thumb.h} rgba={rgba} class="fit" /></div>;
}

function Storage({ n }: { n: number }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof storageInfo>>>(null);
  useEffect(() => { storageInfo().then(setInfo, () => {}); }, [n]);
  return (
    <div class="foot">
      Снимки хранятся только на этом телефоне
      {info && info.used > 0 && <><br />Занято {size(info.used)}{info.quota ? ` из ${size(info.quota)} доступных` : ''}</>}
    </div>
  );
}

export function PatientsScreen(props: {
  patients: PatientMeta[];
  busy: Busy | null;
  last: LastOpen | null;
  error: string;
  onOpen: (files: { name: string; blob: Blob }[]) => void;
  demos?: [string, () => void][];
  onPick: (p: PatientMeta) => void;
}) {
  const pick = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []).map((f) => ({ name: f.name, blob: f as Blob }));
    input.value = '';
    if (files.length) props.onOpen(files);
  };
  const { busy, last } = props;
  const shots = props.patients.reduce((n, p) => n + p.shots.length, 0);
  return (
    <div class="screen">
      <div class="bar"><h2>Пациенты</h2></div>
      <label class={'btn green' + (busy ? ' off' : '')}>
        + Открыть снимки
        <input type="file" multiple hidden onChange={pick} disabled={!!busy} />
      </label>
      <div class="hint">Архив .zip или файлы DICOM из почты, Telegram или «Файлов»</div>
      {!busy && props.demos?.map(([t, run]) => <button class="btn ghost" onClick={run}>{t}</button>)}
      {import.meta.env.DEV && last?.seconds !== undefined && !busy && <div class="hint">Открыто и сохранено за {last.seconds.toFixed(1).replace('.', ',')} с</div>}
      {busy?.phase === 'read' && (
        <div class="prog">
          <b>Открываю снимки…</b>
          <div class="track"><div class="fill" style={{ width: `${Math.round((100 * busy.p.bytesRead) / Math.max(1, busy.p.totalBytes))}%` }} /></div>
          <span>Прочитано {mb(busy.p.bytesRead)} из {mb(busy.p.totalBytes)} МБ · файлов: {busy.p.images} · не закрывайте приложение</span>
        </div>
      )}
      {busy?.phase === 'save' && (
        <div class="prog">
          <b>Сохраняю на телефон…</b>
          <div class="track"><div class="fill" style={{ width: `${Math.round((100 * busy.done) / Math.max(1, busy.total))}%` }} /></div>
          <span>Снимков сохранено: {busy.done} из {busy.total} · не закрывайте приложение</span>
        </div>
      )}
      {props.error && !busy && <div class="warnbox">{props.error}</div>}
      {last && !busy && last.found === 0 && last.failed.length === 0 && <div class="warnbox">В выбранном не нашлось снимков DICOM.</div>}
      {last && !busy && last.failed.length > 0 && (
        <details class="warnbox">
          <summary>Не удалось открыть: {last.failed.length}</summary>
          {last.failed.slice(0, 20).map((f) => <div class="small">{f.fileName} — {f.reason}</div>)}
        </details>
      )}
      {props.patients.map((p) => (
        <button class="card" onClick={() => props.onPick(p)}>
          <Thumb s={p.shots[0]!} />
          <div class="t"><b>{shortName(p.name)}</b><span>{summary(p)}</span><span>последний снимок {fmtDate(p.shots[0]!.studyDate)}</span></div>
          <div class="arr">›</div>
        </button>
      ))}
      {props.patients.length === 0 && !busy && <div class="empty">Здесь появятся пациенты, когда вы откроете их снимки. Открытые снимки остаются на телефоне — второй раз архив не нужен.</div>}
      <Storage n={shots} />
    </div>
  );
}

export function FolderScreen(props: { patient: PatientMeta; onBack: () => void; onPick: (s: ShotMeta) => void; onDelete: () => Promise<void> }) {
  const p = props.patient;
  const [ask, setAsk] = useState(false);
  const ct = p.shots.filter((s) => s.kind === 'ct'), xr = p.shots.filter((s) => s.kind !== 'ct');
  const bytes = p.shots.reduce((n, s) => n + s.bytes, 0);
  return (
    <div class="screen">
      <div class="bar"><button class="back" onClick={props.onBack}>‹</button><div class="who"><b>{p.name}</b><span>{p.shots.length} сним.{p.birthDate ? ' · род. ' + fmtDate(p.birthDate) : ''}</span></div></div>
      {ct.length > 0 && <div class="sec">КТ</div>}
      {ct.map((s) => (
        <button class="card" onClick={() => props.onPick(s)}>
          <Thumb s={s} />
          <div class="t"><b>КТ</b><span>{fmtDate(s.studyDate)} · {s.slices} слоёв · {size(s.bytes)}</span></div>
          <div class="arr">›</div>
        </button>
      ))}
      {xr.length > 0 && <div class="sec">Рентген</div>}
      <div class="grid">
        {xr.map((s) => (
          <button class={'shot' + (s.kind === 'opg' ? ' wide' : '')} onClick={() => props.onPick(s)}>
            <Thumb s={s} />
            <b>{KIND_TEXT[s.kind]}</b><span>{fmtDate(s.studyDate)}</span>
          </button>
        ))}
      </div>
      <button class="btn del" onClick={() => setAsk(true)}>Удалить пациента</button>
      {ask && (
        <ConfirmDelete title={`Удалить пациента ${shortName(p.name)}?`} onYes={props.onDelete} onNo={() => setAsk(false)}>
          С телефона удалятся все снимки пациента: {summary(p)}, {size(bytes)}. Вернуть их можно, только открыв архив заново.
        </ConfirmDelete>
      )}
    </div>
  );
}
