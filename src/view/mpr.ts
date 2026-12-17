import type { Volume } from '../dicom/volume';

/** Плоская картинка из КТ: значения построчно, размер в миллиметрах — для правильных пропорций. */
export interface Plane {
  w: number;
  h: number;
  values: Int16Array | Float32Array;
  mmW: number;
  mmH: number;
}

/** Срез сверху: верх картинки — перед пациента, слева — его правая сторона. */
export function axialPlane(v: Volume, z: number): Plane {
  const n = v.nx * v.ny;
  return { w: v.nx, h: v.ny, values: v.data.subarray(z * n, z * n + n), mmW: v.nx * v.spacing[0], mmH: v.ny * v.spacing[1] };
}

/** Срез спереди (через строку y): верх картинки — верх пациента. */
export function coronal(v: Volume, y: number): Plane {
  const { nx, ny, nz } = v, out = new Int16Array(nx * nz);
  for (let z = 0; z < nz; z++) out.set(v.data.subarray(y * nx + z * nx * ny, y * nx + z * nx * ny + nx), (nz - 1 - z) * nx);
  return { w: nx, h: nz, values: out, mmW: nx * v.spacing[0], mmH: nz * v.spacing[2] };
}

/** Срез сбоку (через столбец x): слева перед пациента, верх — верх. */
export function sagittal(v: Volume, x: number): Plane {
  const { nx, ny, nz } = v, out = new Int16Array(ny * nz);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) out[(nz - 1 - z) * ny + y] = v.data[x + y * nx + z * nx * ny]!;
  return { w: ny, h: nz, values: out, mmW: ny * v.spacing[1], mmH: nz * v.spacing[2] };
}

/** Значение в точке (мм от угла объёма), трилинейно; снаружи — минимум окна. */
export function sampleMm(v: Volume, xm: number, ym: number, zm: number): number {
  const fx = xm / v.spacing[0] - 0.5, fy = ym / v.spacing[1] - 0.5, fz = zm / v.spacing[2] - 0.5;
  const x = Math.floor(fx), y = Math.floor(fy), z = Math.floor(fz);
  if (x < 0 || y < 0 || z < 0 || x >= v.nx - 1 || y >= v.ny - 1 || z >= v.nz - 1) return v.lo;
  const a = fx - x, b = fy - y, c = fz - z, sx = 1, sy = v.nx, sz = v.nx * v.ny, i = x + y * sy + z * sz, d = v.data;
  const l = (p: number, q: number, t: number) => p + (q - p) * t;
  return l(
    l(l(d[i]!, d[i + sx]!, a), l(d[i + sy]!, d[i + sy + sx]!, a), b),
    l(l(d[i + sz]!, d[i + sz + sx]!, a), l(d[i + sz + sy]!, d[i + sz + sy + sx]!, a), b),
    c,
  );
}
