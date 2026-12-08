'use client';

import { useEffect, useState } from 'react';
import { errorMessage, formatLibyanPhone, Language, StoreReviewSettings } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

const tripoliDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli' }).format(d);

/** Super admin only: a fixed login code for the App Store and Google Play reviewers, until a date. */
export function StoreReviewForm({ lang }: { lang: Language }) {
  const L = makeL(lang);
  const [saved, setSaved] = useState<StoreReviewSettings | null>(null);
  const [phones, setPhones] = useState('');
  const [code, setCode] = useState('');
  const [until, setUntil] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const show = (r: StoreReviewSettings) => {
    setSaved(r);
    setPhones(r.phones.map(formatLibyanPhone).join('، '));
    setCode(r.code);
    setUntil(r.until);
  };

  useEffect(() => {
    api<StoreReviewSettings>('/admin/settings/store-review').then((r) => r.ok && show(r.data));
  }, []);

  async function send(body: StoreReviewSettings) {
    const res = await api<StoreReviewSettings>('/admin/settings/store-review', { method: 'PUT', body: JSON.stringify(body) });
    if (res.ok) {
      show(res.data);
      setMessage({ ok: true, text: res.data.phones.length ? L('حُفظ.', 'Saved.') : L('أُوقف دخول المراجعين.', 'Reviewer access is off.') });
    } else setMessage({ ok: false, text: errorMessage(lang, res.error) });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const list = phones.split(/[,،\s]+/).filter(Boolean);
    void send({ phones: list, code, until });
  }

  function newCode() {
    let c = '';
    do c = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    while (/^(\d)\1{5}$/.test(c));
    setCode(c);
  }

  if (!saved) return null;
  const active = saved.phones.length > 0 && !!saved.until && saved.until >= tripoliDay(new Date());
  const max = tripoliDay(new Date(Date.now() + 60 * 24 * 3600_000));

  return (
    <form className="card" onSubmit={save}>
      <h2>{active ? L('دخول مراجعي المتاجر: يعمل', 'Store reviewer access: on') : L('دخول مراجعي المتاجر', 'Store reviewer access')}</h2>
      <p className="muted">
        {L(
          'مراجعو App Store وGoogle Play لا تصلهم رسائل ليبية. اكتب رقمًا أو رقمين، ورمزًا ثابتًا من 6 أرقام، وآخر يوم يعمل فيه. اكتب الرقم والرمز في خانة "App access" عند إرسال التطبيق للمراجعة، وأوقفه بعد قبوله. رقم السائق يجب أن يكون مسجلًا كسائق في المكتب. لا تستخدم رقم مستخدم حقيقي.',
          'App Store and Google Play reviewers cannot receive a Libyan SMS. Enter one or two numbers, a fixed 6-digit code and the last day it works. Put the number and code in "App access" when you send the app for review, and turn it off once approved. A driver number must be registered as a driver at the office. Never use a real user’s number.',
        )}
      </p>
      <div className="settings-grid">
        <label>
          {L('أرقام المراجعين', 'Reviewer numbers')}
          <input dir="ltr" value={phones} onChange={(e) => setPhones(e.target.value)} placeholder="091 234 5678, 092 …" />
          <span className="hint">{L('حتى رقمين، تفصل بينهما فاصلة.', 'Up to two, separated by a comma.')}</span>
        </label>
        <label>
          {L('الرمز الثابت', 'Fixed code')}
          <span className="input-unit">
            <input dir="ltr" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            <button type="button" className="ghost" onClick={newCode}>{L('رمز جديد', 'New code')}</button>
          </span>
        </label>
        <label>
          {L('آخر يوم', 'Last day')}
          <input type="date" dir="ltr" value={until} min={tripoliDay(new Date())} max={max} onChange={(e) => setUntil(e.target.value)} />
          <span className="hint">{L('حتى 60 يومًا. يتوقف وحده بعده.', 'Up to 60 days. It stops by itself after.')}</span>
        </label>
      </div>
      <div className="actions" style={{ marginBlockStart: 16 }}>
        <button type="submit">{L('حفظ', 'Save')}</button>
        {saved.phones.length > 0 && (
          <button type="button" className="ghost" onClick={() => send({ phones: [], code: '', until: '' })}>
            {L('أوقف الآن', 'Turn off now')}
          </button>
        )}
      </div>
      {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
    </form>
  );
}
