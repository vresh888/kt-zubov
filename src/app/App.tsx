import { useEffect, useState } from 'preact/hooks';
import { openFiles, type OpenProgress, type OpenResult } from '../dicom/open';
import { clearOldStorage, deletePatient, deleteShot, loadCatalog, saveOpened, type PatientMeta } from '../storage/shelf';
import { crashText, mark, markDone, takeCrash } from './trace';
import { FolderScreen, PatientsScreen } from '../screens/Patients';
import { ViewerScreen } from '../screens/Viewer';

/** Что сейчас делается: читаем архив, затем сохраняем снимки по одному. */
export type Busy = { phase: 'read'; p: OpenProgress } | { phase: 'save'; done: number; total: number };

/** Итог последнего открытия — без самих снимков, чтобы они не держались в памяти. */
export interface LastOpen { found: number; failed: OpenResult['failed']; seconds?: number }

export function App() {
  const [patients, setPatients] = useState<PatientMeta[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [last, setLast] = useState<LastOpen | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [nav, setNav] = useState<{ patient?: string; shot?: string }>({});
  const [crash, setCrash] = useState(takeCrash);

  useEffect(() => {
    loadCatalog().then(setPatients, (e) => { console.error(e); setLoadError(true); setPatients([]); });
    clearOldStorage(); // снимки прежней версии, которые хранились на телефоне
  }, []);

  const open = async (files: { name: string; blob: Blob }[]) => {
    setSaveError(false);
    setCrash(null);
    const t0 = performance.now();
    const mbs = (n: number) => Math.round(n / 1048576);
    let marked = -1;
    mark('read', 'начало');
    setBusy({ phase: 'read', p: { bytesRead: 0, totalBytes: files.reduce((n, f) => n + f.blob.size, 0), images: 0 } });
    try {
      const r = await openFiles(files, (p) => {
        setBusy({ phase: 'read', p });
        if (p.images >= marked + 50) { marked = p.images; mark('read', `файлов ${p.images}, ${mbs(p.bytesRead)} из ${mbs(p.totalBytes)} МБ`); }
      });
      const total = r.patients.reduce((n, p) => n + p.series.length, 0);
      const slices = r.patients.reduce((n, p) => n + p.series.reduce((k, s) => k + s.images.length, 0), 0);
      setLast({ found: total, failed: r.failed });
      let opened: { patient: string; shot: string } | undefined;
      if (total) {
        mark('build', `снимков ${total}, слоёв ${slices}`);
        setBusy({ phase: 'save', done: 0, total });
        const cat = await saveOpened(r.patients, (c, done) => { setPatients(c); setBusy({ phase: 'save', done, total }); });
        // открыли одно КТ или один снимок — сразу показываем его
        const p = r.patients.length === 1 && r.patients[0]!.series.length === 1 ? cat.find((c) => c.key === r.patients[0]!.key) : undefined;
        const s = p?.shots.find((x) => x.id === p.key + '#' + r.patients[0]!.series[0]!.uid);
        if (p && s) opened = { patient: p.key, shot: s.id };
      }
      markDone();
      setLast({ found: total, failed: r.failed, seconds: (performance.now() - t0) / 1000 });
      if (opened) setNav(opened);
    } catch (e) {
      console.error(e);
      markDone();
      setSaveError(true);
      loadCatalog().then(setPatients, () => {});
    } finally {
      setBusy(null);
    }
  };
  // только при npm run dev: вымышленные примеры; большие КТ — из dev-samples (scripts/make-samples.ts)
  const big = (file: string) => async () => {
    const r = await fetch('./dev-samples/' + file);
    if (!r.ok) { alert('Нет файла dev-samples/' + file + ': запустите scripts/make-samples.ts'); return; }
    await open([{ name: file, blob: await r.blob() }]);
  };
  const demos: [string, () => void][] | undefined = import.meta.env.DEV
    ? [
        ['Пример (вымышленный)', async () => {
          const { fakeArchive } = await import('../dev/fakeJaw');
          await open([{ name: 'пример.zip', blob: new Blob([fakeArchive()]) }]);
        }],
        ['Большое КТ (проверка, 70 МБ)', big('big-400.zip')],
        ['Очень большое КТ (проверка, 150 МБ)', big('big-520.zip')],
      ]
    : undefined;

  if (!patients) return <div class="screen"><div class="hint">Открываю…</div></div>;
  const patient = patients.find((p) => p.key === nav.patient);
  const shot = patient?.shots.find((s) => s.id === nav.shot);
  if (patient && shot)
    return (
      <ViewerScreen
        patient={patient}
        shot={shot}
        onBack={() => setNav({ patient: patient.key })}
        onDelete={async () => {
          const cat = await deleteShot(shot.id);
          setPatients(cat);
          setNav(cat.some((p) => p.key === patient.key) ? { patient: patient.key } : {});
        }}
      />
    );
  if (patient)
    return (
      <FolderScreen
        patient={patient}
        onBack={() => setNav({})}
        onPick={(s) => setNav({ patient: patient.key, shot: s.id })}
        onDelete={async () => { setPatients(await deletePatient(patient.key)); setNav({}); }}
      />
    );
  return (
    <PatientsScreen
      patients={patients}
      busy={busy}
      last={last}
      error={
        loadError ? 'Не удалось запустить приложение. Закройте его и откройте снова.'
        : saveError ? 'Не все снимки открылись. Закройте приложение, откройте снова и выберите архив ещё раз.'
        : crash ? crashText(crash)
        : ''
      }
      onOpen={open}
      demos={demos}
      onPick={(p) => setNav({ patient: p.key })}
    />
  );
}
