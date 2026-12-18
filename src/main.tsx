import { render } from 'preact';
import { App } from './app/App';
import './styles.css';

// Только при npm run dev: ошибки видны прямо на экране (на iPhone консоли нет).
if (import.meta.env.DEV) {
  const show = (msg: string) => {
    let box = document.getElementById('dev-errors');
    if (!box) {
      box = document.createElement('div');
      box.id = 'dev-errors';
      box.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:99;background:#b3261e;color:#fff;font:12px/1.35 monospace;padding:8px 10px;border-radius:10px;max-height:40vh;overflow:auto;white-space:pre-wrap';
      box.onclick = () => box!.remove();
      document.body.appendChild(box);
    }
    box.textContent += (box.textContent ? '\n' : '') + msg;
  };
  addEventListener('error', (e) => show('Ошибка: ' + (e.message || e.error)));
  addEventListener('unhandledrejection', (e) => show('Ошибка: ' + (e.reason?.stack || e.reason)));
  const err = console.error;
  console.error = (...a: unknown[]) => { err(...a); show(a.map((x) => (x instanceof Error ? x.stack || x.message : String(x))).join(' ')); };
}

// В опубликованной версии приложение открывается и без интернета (public/sw.js).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js').catch(() => {});
}

render(<App />, document.getElementById('app')!);
