import type { Volume3d } from './volume3d';

export interface Camera { yaw: number; pitch: number; dist: number }
export const FRONT: Camera = { yaw: 0, pitch: 0.1, dist: 1.6 };
export const OBLIQUE: Camera = { yaw: 0.6, pitch: 0.3, dist: 1.6 };

const VS = `#version 300 es
out vec2 uv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p * 2. - 1.; gl_Position = vec4(uv, 0, 1); }`;

// Луч из глаза идёт сквозь объём до первой точки плотнее порога; освещение — по направлению изменения плотности.
// Мир: X — направо (правая сторона пациента слева, как при взгляде в лицо), Y — вверх, Z — от лица назад.
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler3D vol;
uniform vec3 box;      // размеры по X (ширина), Y (высота), Z (глубина)
uniform vec3 texel;    // шаг вокселя в координатах текстуры
uniform float yaw, pitch, dist, iso, aspect;
in vec2 uv; out vec4 o;
vec3 tx(vec3 p) { return vec3(p.x / box.x, p.z / box.z, p.y / box.y); }
float V(vec3 p) { return texture(vol, tx(p)).r; }
void main() {
  mat3 ry = mat3(cos(yaw), 0., -sin(yaw), 0., 1., 0., sin(yaw), 0., cos(yaw));
  mat3 rx = mat3(1., 0., 0., 0., cos(pitch), sin(pitch), 0., -sin(pitch), cos(pitch));
  mat3 R = ry * rx; vec3 c = box * .5;
  vec3 ro = c + R * vec3(0, 0, -dist), rd = normalize(R * vec3(uv.x * aspect, uv.y, 1.9));
  vec4 bg = vec4(mix(vec3(0.), vec3(.043, .106, .2), .5 + .5 * uv.y), 1.);
  vec3 inv = 1. / rd, t0 = (-ro) * inv, t1 = (box - ro) * inv, mn = min(t0, t1), mx = max(t0, t1);
  float a = max(max(mn.x, mn.y), mn.z), b = min(min(mx.x, mx.y), mx.z);
  if (b <= max(a, 0.)) { o = bg; return; }
  float st = min(texel.x * box.x, min(texel.y * box.z, texel.z * box.y)) * .7, t = max(a, 0.) + st * .5;
  bool hit = false;
  for (int i = 0; i < 1200; i++) { if (t > b) break; if (V(ro + rd * t) >= iso) { hit = true; break; } t += st; }
  if (!hit) { o = bg; return; }
  float lo = t - st, hi = t;
  for (int j = 0; j < 6; j++) { float m = (lo + hi) * .5; if (V(ro + rd * m) >= iso) hi = m; else lo = m; }
  vec3 p = ro + rd * hi;
  vec3 ex = vec3(texel.x * box.x, 0, 0), ey = vec3(0, texel.z * box.y, 0), ez = vec3(0, 0, texel.y * box.z);
  vec3 g = vec3(V(p + ex) - V(p - ex), V(p + ey) - V(p - ey), V(p + ez) - V(p - ez));
  vec3 n = -normalize(g + 1e-6); if (dot(n, rd) > 0.) n = -n;
  float inside = V(p + rd * st * 2.);
  vec3 col = mix(vec3(.86, .80, .68), vec3(.98, .97, .93), smoothstep(iso + .15, iso + .3, inside));
  vec3 L = normalize(-rd + R * vec3(.4, .6, 0.)), H = normalize(L - rd);
  o = vec4(col * (.25 + .8 * max(dot(n, L), 0.)) + .25 * pow(max(dot(n, H), 0.), 40.), 1.);
}`;

/** 3D по объёму КТ на видеокарте телефона (WebGL2). Если WebGL2 нет — create вернёт null. */
export class Renderer3d {
  private constructor(private gl: WebGL2RenderingContext, private prog: WebGLProgram, private v: Volume3d) {}

  static create(canvas: HTMLCanvasElement, v: Volume3d): Renderer3d | null {
    const gl = canvas.getContext('webgl2', { antialias: false });
    if (!gl) return null;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
    gl.useProgram(prog);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, v.nx, v.ny, v.nz, 0, gl.RED, gl.UNSIGNED_BYTE, v.data);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    return new Renderer3d(gl, prog, v);
  }

  draw(cam: Camera, iso: number) {
    const { gl, prog, v } = this;
    const c = gl.canvas as HTMLCanvasElement, r = c.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    const U = (n: string) => gl.getUniformLocation(prog, n);
    // box в шейдере: X — ширина, Y — высота (ось z объёма), Z — глубина (ось y объёма)
    gl.uniform3f(U('box'), v.box[0], v.box[2], v.box[1]);
    gl.uniform3f(U('texel'), 1 / v.nx, 1 / v.ny, 1 / v.nz);
    gl.uniform1f(U('yaw'), cam.yaw);
    gl.uniform1f(U('pitch'), cam.pitch);
    gl.uniform1f(U('dist'), cam.dist);
    gl.uniform1f(U('iso'), iso);
    gl.uniform1f(U('aspect'), w / h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
