import { useEffect, useState } from 'preact/hooks';
import { openFiles, type OpenProgress, type OpenResult } from '../dicom/open';
import { deletePatient, deleteShot, loadCatalog, saveOpened, type PatientMeta } from '../storage/shelf';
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

  useEffect(() => {
    loadCatalog().then(setPatients, (e) => { console.error(e); setLoadError(true); setPatients([]); });
  }, []);

  const open = async (files: { name: string; blob: Blob }[]) => {
    setSaveError(false);
    const t0 = performance.now();
    setBusy({ phase: 'read', p: { bytesRead: 0, totalBytes: files.reduce((n, f) => n + f.blob.size, 0), images: 0 } });
    try {
      const r = await openFiles(files, (p) => setBusy({ phase: 'read', p }));
      const total = r.patients.reduce((n, p) => n + p.series.length, 0);
      setLast({ found: total, failed: r.failed });
      if (total) {
        setBusy({ phase: 'save', done: 0, total });
        await saveOpened(r.patients, (cat, done) => { setPatients(cat); setBusy({ phase: 'save', done, total }); });
      }
      setLast({ found: total, failed: r.failed, seconds: (performance.now() - t0) / 1000 });
    } catch (e) {
      console.error(e);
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
        loadError ? 'Не удалось прочитать сохранённые снимки. Закройте приложение и откройте снова.'
        : saveError ? 'Не все снимки сохранились: на телефоне может не хватать места. Удалите ненужные снимки и откройте архив ещё раз.'
        : ''
      }
      onOpen={open}
      demos={demos}
      onPick={(p) => setNav({ patient: p.key })}
    />
  );
}
