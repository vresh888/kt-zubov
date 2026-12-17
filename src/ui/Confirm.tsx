import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';

/** Окно снизу «Удалить …?» с красной «Да, удалить» и «Отмена» (как в «Чистыми за день»). */
export function ConfirmDelete(props: { title: string; children?: ComponentChildren; onYes: () => Promise<void> | void; onNo: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div class="sheet-bg" onClick={(e) => { if (e.target === e.currentTarget && !busy) props.onNo(); }}>
      <div class="sheet">
        <b class="sheet-t">{props.title}</b>
        {props.children && <div class="sheet-x">{props.children}</div>}
        <button class="btn red" disabled={busy} onClick={async () => { setBusy(true); try { await props.onYes(); } finally { setBusy(false); } }}>
          {busy ? 'Удаляю…' : 'Да, удалить'}
        </button>
        <button class="btn btn-cancel" disabled={busy} onClick={props.onNo}>Отмена</button>
      </div>
    </div>
  );
}
