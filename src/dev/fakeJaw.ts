// Вымышленная челюсть для разработки (только `npm run dev`): настоящих снимков у нас нет.
// Тот же рисунок, что в макете prototype/mockup.html, но собранный в файлы DICOM и zip —
// так проверяется весь путь «архив → пациенты → просмотр».
import { zipSync } from 'fflate';
import { makeDicom } from '../dicom/testing/makeDicom';

const FOV = 70; // мм на ширину объёма

export function fakeJaw(N = 144) {
  const NX = N, NY = N, NZ = Math.round(N * 96 / 112), P = NX * NY;
  const vol = new Float32Array(P * NZ);
  const cx = (t: number) => 0.5 + 0.30 * t, cy = (t: number) => 0.22 + 0.42 * t * t;
  const nrm = (t: number): [number, number] => { const tx = 0.30, ty = 0.84 * t, l = Math.hypot(tx, ty); return [ty / l, -tx / l]; };
  const TSN = 1000, tArr: number[] = [], sArr: number[] = [];
  let S = 0;
  for (let i = 0; i <= TSN; i++) { const t = -1 + 2 * i / TSN; if (i) S += Math.hypot(cx(t) - cx(tArr[i - 1]!), cy(t) - cy(tArr[i - 1]!)); tArr.push(t); sArr.push(S); }
  const tOfS = (s: number) => { let lo = 0, hi = TSN; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (sArr[m]! < s) lo = m; else hi = m; } return tArr[hi]!; };
  const W = [1.4, 1.4, 1.0, 1.0, 0.9, 0.8, 0.8, 0.8, 0.8, 0.9, 1.0, 1.0, 1.4, 1.4];
  const WS = W.reduce((a, b) => a + b), edges = [S * 0.03];
  for (const w of W) edges.push(edges[edges.length - 1]! + w / WS * S * 0.94);
  const MISSING = 12, FILLED = 3;
  const pT = new Float32Array(P), pR = new Float32Array(P), pK = new Int8Array(P), pU = new Float32Array(P), pEnd = new Uint8Array(P);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const x = (i + .5) / NX, y = (j + .5) / NY; let best = 1e9, bi = 0;
    for (let q = 0; q <= TSN; q += 2) { const d = (x - cx(tArr[q]!)) ** 2 + (y - cy(tArr[q]!)) ** 2; if (d < best) { best = d; bi = q; } }
    const t = tArr[bi]!, n = nrm(t), id = i + j * NX;
    pT[id] = t; pR[id] = (x - cx(t)) * n[0] + (y - cy(t)) * n[1]; pEnd[id] = bi < 4 || bi > TSN - 4 ? 1 : 0;
    const s = sArr[bi]!; let k = -1;
    for (let q = 0; q < 14; q++) if (s >= edges[q]! && s < edges[q + 1]!) k = q;
    pK[id] = k; pU[id] = k < 0 ? 9 : (s - (edges[k]! + edges[k + 1]!) / 2) / ((edges[k + 1]! - edges[k]!) / 2);
  }
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let z = 0; z < NZ; z++) {
    const zn = (z + .5) / NZ;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const id = i + j * NX, x = (i + .5) / NX, y = (j + .5) / NY;
      const t = pT[id]!, r = pR[id]!, at = Math.abs(t), k = pK[id]!, u = pU[id]!, end = pEnd[id];
      let v = 0;
      if (((x - .5) / .47) ** 2 + ((y - .52) / .49) ** 2 < 1) v = 0.12;
      const wl = 0.06 + 0.015 * at, el = (r / wl) ** 2 + ((zn - 0.22) / 0.17) ** 2;
      if (!end && el <= 1) v = el > 0.72 ? 0.78 : 0.52;
      if (!end && at > 0.3 && ((r + 0.008) / 0.013) ** 2 + ((zn - 0.16) / 0.013) ** 2 < 1) v = 0.16;
      const wu = 0.065 + 0.02 * at, eu = (r / wu) ** 2 + ((zn - 0.77) / 0.17) ** 2;
      if (!end && eu <= 1) v = eu > 0.72 ? 0.78 : 0.52;
      if (r < -0.02 && y < 0.62 && zn > 0.79 && zn < 0.83 && ((x - .5) / .3) ** 2 < 1) v = Math.max(v, 0.6);
      if (!end && at > 0.45 && at < 0.98 && ((r + 0.01) / 0.05) ** 2 + ((zn - 0.87) / 0.06) ** 2 < 1) v = 0.03;
      if (!end && k >= 0 && Math.abs(u) < 1) {
        const hr = W[k]! > 1.2 ? 0.05 : 0.036;
        for (const up of [false, true]) {
          if (!up && k === MISSING) continue;
          const zc = up ? 1 - zn : zn;
          const crown = zc >= 0.40 && zc <= 0.495, root = zc >= 0.19 && zc < 0.40;
          if (!crown && !root) continue;
          let f = 1;
          if (root) f = 0.42 + 0.58 * (zc - 0.19) / 0.21;
          if (crown && zc > 0.465) f = 1 - 0.25 * (zc - 0.465) / 0.03;
          const e = (u / (0.92 * f)) ** 2 + (r / (hr * f)) ** 2;
          if (e > 1) continue;
          let tv = crown && e > 0.55 ? 1.0 : 0.86;
          const pulp = (u / (crown ? 0.38 : 0.2)) ** 2 + (r / (hr * (crown ? 0.38 : 0.2))) ** 2;
          if (pulp < 1 && zc > 0.21 && zc < 0.445) tv = up && k === FILLED ? 1.0 : 0.26;
          if (up && k === FILLED && crown && zc > 0.47 && e < 0.5) tv = 1.0;
          v = tv;
        }
      }
      vol[id + z * P] = v + (rnd() - 0.5) * 0.05;
    }
  }
  const at3 = (i: number, j: number, k: number) => (i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ ? 0 : vol[i + j * NX + k * P]!);
  const samp = (x: number, y: number, z: number) => {
    const fx = x * NX - .5, fy = y * NY - .5, fz = z * NZ - .5;
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), a = fx - i, b = fy - j, c = fz - k;
    const l = (p: number, q: number, w: number) => p + (q - p) * w;
    return l(l(l(at3(i, j, k), at3(i + 1, j, k), a), l(at3(i, j + 1, k), at3(i + 1, j + 1, k), a), b),
      l(l(at3(i, j, k + 1), at3(i + 1, j, k + 1), a), l(at3(i, j + 1, k + 1), at3(i + 1, j + 1, k + 1), a), b), c);
  };
  /** «Просвечивание» вдоль дуги: как прицельный или панорамный снимок. */
  const xray = (s0: number, s1: number, z0: number, z1: number, w: number, rr: number) => {
    const h = Math.round(w * ((z1 - z0) * NZ / NX) / (s1 - s0)), out = new Uint16Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tOfS(s0 + (s1 - s0) * (x + .5) / w), n = nrm(t), z = z1 - (z1 - z0) * (y + .5) / h;
      let a = 0; for (let q = -10; q <= 10; q++) { const r = rr * q / 10; a += Math.max(0, samp(cx(t) + n[0] * r, cy(t) + n[1] * r, z) - 0.12); }
      out[x + y * w] = Math.round(4095 * (1 - Math.exp(-a / 21 * 1.6)));
    }
    return { w, h, pixels: out, mm: ((s1 - s0) * FOV) / w };
  };
  const sT = (edges[FILLED]! + edges[FILLED + 1]!) / 2, dsT = (edges[FILLED + 1]! - edges[FILLED]!) * 2;
  return { NX, NY, NZ, vol, mm: FOV / NX, pa: () => xray(sT - dsT, sT + dsT, 0.48, 0.93, 300, 0.05), opg: () => xray(0, S, 0.04, 0.96, 900, 0.075) };
}

/**
 * Вымышленный архив: КТ, прицельный и ОПТГ одного пациента, прицельный другого.
 * big — для проверки памяти на телефоне: только одно КТ размера N (настоящие КЛКТ — 400…600 точек по стороне).
 */
export function fakeArchive(big?: { N: number; id: string; name: string }): Uint8Array {
  const j = fakeJaw(big?.N);
  const name = new TextEncoder().encode(big?.name ?? 'Морозова^Анна^Петровна');
  const who = { patientId: big?.id ?? 'DEMO-1', patientNameBytes: name, charset: 'ISO_IR 192', birthDate: '19850314' };
  const files: Record<string, Uint8Array> = {};
  const n = j.NX * j.NY;
  for (let z = 0; z < j.NZ; z++) {
    const px = new Int16Array(n);
    for (let i = 0; i < n; i++) px[i] = Math.round(j.vol[z * n + i]! * 3000 - 1000);
    // в файле слои сверху вниз и с перепутанными номерами — как бывает в настоящих архивах
    files[`DICOM/CT/I${String((z * 37) % j.NZ).padStart(4, '0')}`] = makeDicom({
      ...who, rows: j.NY, cols: j.NX, pixels: px, signed: true, modality: 'CT', seriesUid: '1.2.826.0.1.1', studyDate: '20261212',
      pixelSpacing: [j.mm, j.mm], position: [0, 0, z * j.mm], orientation: [1, 0, 0, 0, 1, 0], instance: j.NZ - z, sliceThickness: j.mm,
    });
  }
  if (big) return zipSync(files, { level: 1 });
  const pa = j.pa(), opg = j.opg();
  files['DICOM/IO/0001'] = makeDicom({ ...who, rows: pa.h, cols: pa.w, pixels: pa.pixels, modality: 'IO', seriesUid: '1.2.826.0.1.2', studyDate: '20261214', imagerSpacing: [pa.mm, pa.mm] });
  files['DICOM/PX/0001'] = makeDicom({ ...who, rows: opg.h, cols: opg.w, pixels: opg.pixels.map((v) => 4095 - v), monochrome1: true, modality: 'PX', seriesUid: '1.2.826.0.1.3', studyDate: '20261128', imagerSpacing: [opg.mm, opg.mm] });
  files['DICOM/IO/0002'] = makeDicom({ rows: pa.h, cols: pa.w, pixels: pa.pixels, modality: 'IO', seriesUid: '1.2.826.0.2.1', studyDate: '20261121', patientId: 'DEMO-2', patientNameBytes: new TextEncoder().encode('Ким^Лев^Андреевич'), charset: 'ISO_IR 192', imagerSpacing: [pa.mm, pa.mm] });
  files['VIEWER/viewer.exe'] = new Uint8Array([77, 90, 0, 0]);
  return zipSync(files);
}
