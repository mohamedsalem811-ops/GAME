'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, Language, STAFF_ROLES, translate, MessageKey } from '@wasly/shared';

export function AddStaffForm({ lang }: { lang: Language }) {
  const t = (key: MessageKey) => translate(lang, key);
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<string>('dispatcher');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/backend/admin/staff', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone, role, ...(name.trim() ? { name: name.trim() } : {}) }),
    });
    if (res.ok) {
      setMessage({ ok: true, text: t('staff.saved') });
      setPhone('');
      setName('');
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      setMessage({ ok: false, text: errorMessage(lang, data.error) });
    }
  }

  return (
    <form onSubmit={submit} className="card">
      <h2>{t('staff.add')}</h2>
      <div className="grid-form">
        <div><label htmlFor="s-phone">{t('staff.phone')}</label><input id="s-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required /></div>
        <div><label htmlFor="s-name">{t('staff.name')}</label><input id="s-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div>
          <label htmlFor="s-role">{t('staff.role')}</label>
          <select id="s-role" value={role} onChange={(e) => setRole(e.target.value)}>
            {STAFF_ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}` as MessageKey)}</option>)}
          </select>
        </div>
        <div><button type="submit">{t('staff.save')}</button></div>
      </div>
      {message && <p className={message.ok ? 'muted' : 'error'}>{message.text}</p>}
    </form>
  );
}
