import { useState } from 'preact/hooks';
import type { Patient, Series } from '../dicom/group';
import { openFiles, type OpenProgress, type OpenResult } from '../dicom/open';
import { FolderScreen, PatientsScreen } from '../screens/Patients';
import { ViewerScreen } from '../screens/Viewer';

/** Добавляет открытых пациентов к уже открытым: тот же пациент — та же папка, та же серия — заменяется. */
export function mergePatients(old: Patient[], add: Patient[]): Patient[] {
  const out = old.map((p) => ({ ...p, series: [...p.series] }));
  for (const p of add) {
    const have = out.find((o) => o.key === p.key);
    if (!have) { out.push(p); continue; }
    for (const s of p.series) {
      const i = have.series.findIndex((o) => o.uid === s.uid);
      if (i >= 0) have.series[i] = s; else have.series.push(s);
    }
    have.series.sort((a, b) => b.studyDate.localeCompare(a.studyDate));
  }
  return out;
}

export function App() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [busy, setBusy] = useState<OpenProgress | null>(null);
  const [last, setLast] = useState<OpenResult | null>(null);
  const [nav, setNav] = useState<{ patient?: string; series?: string }>({});

  const open = async (files: { name: string; blob: Blob }[]) => {
    setBusy({ bytesRead: 0, totalBytes: files.reduce((n, f) => n + f.blob.size, 0), images: 0 });
    try {
      const r = await openFiles(files, setBusy);
      setPatients((old) => mergePatients(old, r.patients));
      setLast(r);
    } finally {
      setBusy(null);
    }
  };
  const demo = import.meta.env.DEV
    ? async () => {
        const { fakeArchive } = await import('../dev/fakeJaw');
        await open([{ name: 'пример.zip', blob: new Blob([fakeArchive()]) }]);
      }
    : undefined;

  const patient = patients.find((p) => p.key === nav.patient);
  const series: Series | undefined = patient?.series.find((s) => s.uid === nav.series);
  if (patient && series) return <ViewerScreen patient={patient} series={series} onBack={() => setNav({ patient: patient.key })} />;
  if (patient) return <FolderScreen patient={patient} onBack={() => setNav({})} onPick={(s) => setNav({ patient: patient.key, series: s.uid })} />;
  return <PatientsScreen patients={patients} busy={busy} last={last} onOpen={open} onDemo={demo} onPick={(p) => setNav({ patient: p.key })} />;
}
