/**
 * Где приложение было, когда iPhone его закрыл. На телефоне нет консоли, а Safari при нехватке памяти
 * молча перезапускает страницу. Поэтому перед каждым тяжёлым шагом его название пишется в localStorage
 * (запись сразу на диск), после успеха — «готово». Если при запуске там не «готово», приложение
 * закрылось на этом шаге, и экран «Пациенты» показывает это владельцу.
 */

/** Версия — видна внизу экрана «Пациенты», чтобы понять, дошло ли обновление до телефона. */
export const APP_VERSION = '29.12.2026-2';

const KEY = 'kt-step';

export interface Step { what: string; detail?: string; at: number; v: string }

export function mark(what: string, detail?: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ what, detail, at: Date.now(), v: APP_VERSION } satisfies Step)); } catch { /* нет места — не важно */ }
}

export const markDone = () => mark('done');

/** Шаг, на котором приложение закрылось в прошлый раз (и забыть его), или null. */
export function takeCrash(): Step | null {
  try {
    const raw = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Step;
    return s.what === 'done' ? null : s;
  } catch {
    return null;
  }
}

const STEP_TEXT: Record<string, string> = {
  read: 'чтение архива',
  build: 'сборка КТ',
  show: 'показ КТ',
  '3d': '3D',
  pano: 'панорама',
};

export function crashText(s: Step): string {
  return `В прошлый раз приложение закрылось на шаге «${STEP_TEXT[s.what] ?? s.what}»${s.detail ? ` (${s.detail})` : ''}, версия ${s.v}. Скорее всего, телефону не хватило памяти. Сделайте снимок этого экрана и пришлите разработчику.`;
}
