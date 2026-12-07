'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { errorMessage, Language, SetupStatus } from '@wasly/shared';
import { SETUP_TEXT } from '@/lib/setup-text';
import { api, makeL } from '@/lib/text';

export function SetupList({ lang, initial }: { lang: Language; initial: SetupStatus[] }) {
  const L = makeL(lang);
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const left = items.filter((i) => !i.done).length;

  async function mark(key: SetupStatus['key'], done: boolean) {
    const res = await api<SetupStatus[]>(`/admin/setup/${key}`, { method: 'PUT', body: JSON.stringify({ done }) });
    if (!res.ok) return setError(errorMessage(lang, res.error));
    setItems(res.data);
    router.refresh();
  }

  return (
    <section className="card">
      <p><b>{left === 0 ? L('كل شيء جاهز.', 'Everything is set.') : L(`باقٍ ${left} من ${items.length}`, `${left} of ${items.length} left`)}</b></p>
      <ul className="setup-list">
        {items.map((i) => {
          const t = SETUP_TEXT[i.key];
          return (
            <li key={i.key} className={i.done ? 'done' : ''}>
              <span className="tick" aria-hidden>{i.done ? '✓' : ''}</span>
              <div>
                <b>{L(t.ar, t.en)}</b>
                <p className="muted small">{L(t.howAr, t.howEn)}</p>
                <span className="small muted">
                  {i.done ? L('منجز', 'Done') : L('لم يُنجز', 'Not done')}
                  {i.auto ? ` · ${L('يُفحص تلقائيًا', 'Checked automatically')}` : ''}
                </span>
              </div>
              <div className="actions">
                {t.href && !i.done && <Link className="button-link" href={t.href}>{L('افتح', 'Open')}</Link>}
                {!i.auto && (i.done
                  ? <button type="button" className="ghost" onClick={() => mark(i.key, false)}>{L('تراجع', 'Undo')}</button>
                  : <button type="button" onClick={() => mark(i.key, true)}>{L('علّمه منجزًا', 'Mark done')}</button>)}
              </div>
            </li>
          );
        })}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
