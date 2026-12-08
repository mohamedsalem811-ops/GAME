'use client';

import { useEffect, useState } from 'react';
import { errorMessage, Language, PrivacySettings } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** How long chats, voice notes, photos and recipient details are kept once an order is over. The public privacy policy reads these live. */
export function PrivacyForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [values, setValues] = useState<Record<keyof PrivacySettings, string> | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<PrivacySettings>('/admin/settings/privacy').then((r) => r.ok && setValues({ mediaDays: String(r.data.mediaDays), chatDays: String(r.data.chatDays), recipientDays: String(r.data.recipientDays) }));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<PrivacySettings>('/admin/settings/privacy', { method: 'PUT', body: JSON.stringify({ mediaDays: Number(values!.mediaDays), chatDays: Number(values!.chatDays), recipientDays: Number(values!.recipientDays) }) });
    setMessage(res.ok ? { ok: true, text: L('حُفظ. يسري في المسح اليومي التالي.', 'Saved. It applies from the next daily clean-up.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  const field = (key: keyof PrivacySettings, ar: string, en: string, hintAr: string, hintEn: string) => (
    <label>
      {L(ar, en)}
      <span className="input-unit">
        <input inputMode="numeric" value={values![key]} disabled={!canEdit} onChange={(e) => setValues({ ...values!, [key]: e.target.value })} required />
        <span>{L('يومًا', 'days')}</span>
      </span>
      <span className="hint">{L(hintAr, hintEn)}</span>
    </label>
  );

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('الخصوصية: مدة الاحتفاظ', 'Privacy: how long we keep things')}</h2>
      <p className="muted">
        {L(
          'بعد انتهاء الطلب بهذه المدة تُمحى تلقائيًا. الطلب الذي فيه شكوى مفتوحة يبقى كاملًا حتى تُغلق. سياسة الخصوصية على الموقع تعرض هذه المدد تلقائيًا.',
          'Erased automatically this long after an order ends. An order with an open support ticket keeps everything until it is resolved. The privacy policy on the website shows these periods automatically.',
        )}
      </p>
      {!values ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          <div className="settings-grid">
            {field('mediaDays', 'صور الطلبات', 'Order photos', 'صور الطرد والاستلام والتسليم والمحاولة والإرجاع. من 30 يومًا.', 'Parcel, pickup, delivery, attempt and return photos. 30 days or more.')}
            {field('chatDays', 'المحادثات والرسائل الصوتية', 'Chats and voice notes', 'بين التاجر والسائق والمستلم. من 30 يومًا.', 'Between seller, driver and recipient. 30 days or more.')}
            {field('recipientDays', 'بيانات المستلم', 'Recipient details', 'اسمه ورقمه وعنوانه وتعليقه على الطلب. الطلب ومبالغه تبقى. من 90 يومًا.', 'Their name, phone, address and comment on the order. The order and its money stay. 90 days or more.')}
          </div>
          {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
