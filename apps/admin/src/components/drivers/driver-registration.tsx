'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DRIVER_DOCUMENTS, DriverDocument, DriverView, EXPIRING_DOCUMENTS, ExpiringDocument, errorMessage, formatLibyanPhone, Language, MAX_PHOTO_BYTES, VEHICLE_TYPES } from '@wasly/shared';
import { api, expiryText, makeL, VEHICLE_LABEL } from '@/lib/text';
import { ContractSign } from './contract-sign';

type Detail = 'name' | 'plate' | 'vehicleModel' | 'nationalId' | 'licenceNumber';

const DETAILS: { key: Detail; ar: string; en: string; ltr?: boolean }[] = [
  { key: 'name', ar: 'الاسم الكامل كما في البطاقة', en: 'Full name as on the ID' },
  { key: 'nationalId', ar: 'الرقم الوطني', en: 'National ID number', ltr: true },
  { key: 'licenceNumber', ar: 'رقم رخصة القيادة', en: 'Driving licence number', ltr: true },
  { key: 'plate', ar: 'رقم اللوحة', en: 'Plate number', ltr: true },
  { key: 'vehicleModel', ar: 'نوع المركبة ولونها', en: 'Vehicle make and colour' },
];

type ExpiryField = (typeof EXPIRING_DOCUMENTS)[ExpiringDocument];
const EXPIRY_FIELDS = Object.entries(EXPIRING_DOCUMENTS) as [ExpiringDocument, ExpiryField][];

const DOCS: Record<DriverDocument, [string, string, string, string]> = {
  driver_face: ['صورة السائق', "The driver's face", 'وجه واضح، بدون نظارة شمسية.', 'A clear face, no sunglasses.'],
  id_card: ['البطاقة الشخصية', 'National ID card', 'أو جواز السفر.', 'Or the passport.'],
  licence: ['رخصة القيادة', 'Driving licence', 'الوجه الذي فيه الصورة والتاريخ.', 'The side with the photo and expiry date.'],
  vehicle: ['المركبة', 'The vehicle', 'واللوحة ظاهرة.', 'With the plate showing.'],
  vehicle_papers: ['أوراق المركبة', 'Vehicle papers', 'كتيّب أو رخصة السير.', 'The registration papers.'],
};

const MISSING: Record<string, [string, string]> = {
  name: ['الاسم', 'name'],
  vehicleType: ['نوع المركبة', 'vehicle type'],
  plate: ['رقم اللوحة', 'plate'],
  nationalId: ['الرقم الوطني', 'national ID'],
  licenceNumber: ['رقم الرخصة', 'licence number'],
  contract: ['توقيع العقد', 'signed contract'],
  ...Object.fromEntries(Object.entries(DOCS).map(([k, v]) => [k, [v[0], v[1].toLowerCase()]])),
};

const STATUS: Record<DriverView['status'], [string, string]> = {
  pending: ['لم يُفعَّل بعد', 'Not active yet'],
  active: ['يعمل', 'Active'],
  suspended: ['موقوف', 'Suspended'],
};

export function DriverRegistration({ lang, initial, canEdit }: { lang: Language; initial: DriverView; canEdit: boolean }) {
  const L = makeL(lang);
  const router = useRouter();
  const [d, setD] = useState(initial);
  const [form, setForm] = useState(() => ({
    name: d.name ?? '',
    plate: d.plate ?? '',
    vehicleModel: d.vehicleModel ?? '',
    nationalId: d.nationalId ?? '',
    licenceNumber: d.licenceNumber ?? '',
    vehicleType: d.vehicleType ?? '',
    notes: d.notes ?? '',
  }));
  const [dates, setDates] = useState<Record<ExpiryField, string>>(() => ({
    idExpiresOn: d.idExpiresOn ?? '',
    licenceExpiresOn: d.licenceExpiresOn ?? '',
    vehiclePapersExpiresOn: d.vehiclePapersExpiresOn ?? '',
  }));
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [uploading, setUploading] = useState<DriverDocument | null>(null);
  const [suspending, setSuspending] = useState(false);
  const [reason, setReason] = useState('');

  const fail = (code: string) => setMessage({ ok: false, text: errorMessage(lang, code) });
  const changed = (next: DriverView, text: string) => {
    setD(next);
    setMessage({ ok: true, text });
    router.refresh();
  };

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    // Dates are always sent: an empty one clears it.
    const body = { ...Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim() !== '')), ...dates };
    const res = await api<DriverView>(`/admin/drivers/${d.id}`, { method: 'PATCH', body: JSON.stringify(body) });
    if (res.ok) changed(res.data, L('حُفظت البيانات.', 'Details saved.'));
    else fail(res.error);
  }

  async function upload(kind: DriverDocument, file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_PHOTO_BYTES) return fail('invalid_photo');
    setUploading(kind);
    const body = new FormData();
    body.append('kind', kind);
    body.append('photo', file);
    const res = await api<DriverView>(`/admin/drivers/${d.id}/documents`, { method: 'POST', body });
    setUploading(null);
    if (res.ok) changed(res.data, L(`حُفظت صورة ${DOCS[kind][0]}.`, `${DOCS[kind][1]} photo saved.`));
    else fail(res.error);
  }

  async function activate() {
    const res = await api<DriverView>(`/admin/drivers/${d.id}/activate`, { method: 'POST' });
    if (res.ok) changed(res.data, L('فُعّل الحساب. يستطيع السائق العمل الآن.', 'Account activated. The driver can work now.'));
    else fail(res.error);
  }

  async function suspend(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<DriverView>(`/admin/drivers/${d.id}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) });
    if (res.ok) {
      setSuspending(false);
      setReason('');
      changed(res.data, L('أُوقف الحساب.', 'Account suspended.'));
    } else fail(res.error);
  }

  const latest = (kind: DriverDocument) => d.documents.find((p) => p.kind === kind);
  const ready = d.missing.length === 0;

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>{d.name ?? L('سائق جديد', 'New driver')}</h1>
          <p className="muted">
            <bdi dir="ltr">{formatLibyanPhone(d.phone)}</bdi> · {L(...STATUS[d.status])}
            {d.status === 'suspended' && d.suspendedReason ? ` · ${d.suspendedReason}` : ''}
          </p>
          {d.status !== 'pending' && (
            <p className="muted">
              {L(`سلّم ${d.delivered} طلبًا`, `${d.delivered} delivered`)} ·{' '}
              <span className={d.releases >= 3 ? 'error' : undefined}>{L(`أرجع ${d.releases} طلبًا قبل الاستلام`, `${d.releases} given back before pickup`)}</span>
            </p>
          )}
          {d.practiceDoneAt && (
            <p className="muted">
              {L('أكمل التوصيلة التدريبية يوم', 'Finished the practice delivery on')}{' '}
              {new Date(d.practiceDoneAt).toLocaleDateString(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Tripoli' })}
            </p>
          )}
        </div>
      </header>

      {d.expiring.length > 0 && (
        <section className="card">
          <h2>{L('وثائق تنتهي قريبًا', 'Documents ending soon')}</h2>
          <ul>
            {d.expiring.map((e) => (
              <li key={e.doc} className={e.daysLeft < 0 ? 'error' : undefined}>
                {L(DOCS[e.doc][0], DOCS[e.doc][1])}: <bdi dir="ltr">{e.expiresOn}</bdi> · {expiryText(L, e.daysLeft)}
              </li>
            ))}
          </ul>
          <p className="muted">
            {L(
              'يصل السائق تذكير على هاتفه. إذا انتهت رخصة القيادة أو أوراق المركبة يتوقف عن استقبال الطلبات حتى تُدخل التاريخ الجديد هنا.',
              'The driver gets a reminder on their phone. Once the licence or vehicle papers end, they stop getting orders until you enter the new date here.',
            )}
          </p>
        </section>
      )}

      <section className="card">
        <h2>{L('1. البيانات', '1. Details')}</h2>
        <form onSubmit={saveDetails} className="zone-form">
          <div className="settings-grid">
            {DETAILS.map((f) => (
              <label key={f.key}>
                {L(f.ar, f.en)}
                <input value={form[f.key]} dir={f.ltr ? 'ltr' : undefined} disabled={!canEdit} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              </label>
            ))}
            {EXPIRY_FIELDS.map(([doc, field]) => (
              <label key={field}>
                {L(`تاريخ انتهاء ${DOCS[doc][0]}`, `${DOCS[doc][1]}: ends on`)}
                <input type="date" value={dates[field]} disabled={!canEdit} onChange={(e) => setDates({ ...dates, [field]: e.target.value })} />
              </label>
            ))}
            <label>
              {L('المركبة', 'Vehicle')}
              <select value={form.vehicleType} disabled={!canEdit} onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}>
                <option value="">—</option>
                {VEHICLE_TYPES.map((v) => <option key={v} value={v}>{L(...VEHICLE_LABEL[v])}</option>)}
              </select>
            </label>
          </div>
          <label>
            {L('ملاحظات للمكتب', 'Office notes')}
            <textarea rows={2} value={form.notes} disabled={!canEdit} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          {canEdit && <div className="actions"><button type="submit">{L('حفظ البيانات', 'Save details')}</button></div>}
        </form>
      </section>

      <section className="card">
        <h2>{L('2. صوّر الأوراق', '2. Photograph the papers')}</h2>
        <p className="muted small">{L('على الهاتف أو الجهاز اللوحي يفتح الزر الكاميرا مباشرة. الصور محفوظة ولا يراها إلا الموظفون.', 'On a phone or tablet the button opens the camera directly. Photos are kept private to staff.')}</p>
        <div className="doc-grid">
          {DRIVER_DOCUMENTS.map((kind) => {
            const photo = latest(kind);
            return (
              <div key={kind} className={`doc ${photo ? 'have' : ''}`}>
                {photo ? (
                  <a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt={L(DOCS[kind][0], DOCS[kind][1])} /></a>
                ) : (
                  <div className="doc-empty" aria-hidden>{L('لا صورة', 'No photo')}</div>
                )}
                <b>{L(DOCS[kind][0], DOCS[kind][1])}</b>
                <span className="muted small">{L(DOCS[kind][2], DOCS[kind][3])}</span>
                {canEdit && (
                  <label className={`button ${photo ? 'ghost' : ''}`}>
                    {uploading === kind ? L('يرفع…', 'Uploading…') : photo ? L('صوّر من جديد', 'Retake') : L('صوّر', 'Take photo')}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/heic"
                      capture="environment"
                      hidden
                      disabled={uploading !== null}
                      onChange={(e) => { void upload(kind, e.target.files?.[0]); e.target.value = ''; }}
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <ContractSign lang={lang} driver={d} canEdit={canEdit} onSigned={(next) => changed(next, L('حُفظ التوقيع.', 'Signature saved.'))} />

      <section className="card">
        <h2>{L('4. التفعيل', '4. Activate')}</h2>
        {d.status === 'active' ? (
          <p>{L('الحساب مفعّل والسائق يستطيع العمل.', 'The account is active and the driver can work.')}</p>
        ) : ready ? (
          <p>{L('كل شيء جاهز، والعقد موقّع. فعّل الحساب.', 'Everything is in and the contract is signed. Activate the account.')}</p>
        ) : (
          <p className="muted">
            {L('ينقص قبل التفعيل: ', 'Still missing before activation: ')}
            {d.missing.map((m) => L(...(MISSING[m] ?? [m, m]))).join(L('، ', ', '))}
          </p>
        )}
        {canEdit && (
          <div className="actions">
            {d.status !== 'active' && <button type="button" onClick={activate} disabled={!ready}>{d.status === 'suspended' ? L('أعد التفعيل', 'Reactivate') : L('فعّل الحساب', 'Activate account')}</button>}
            {d.status !== 'suspended' && !suspending && <button type="button" className="danger" onClick={() => setSuspending(true)}>{L('أوقف الحساب', 'Suspend account')}</button>}
          </div>
        )}
        {suspending && (
          <form onSubmit={suspend} className="zone-form" style={{ marginBlockStart: 12 }}>
            <label>
              {L('سبب الإيقاف (يراه السائق)', 'Reason (the driver sees it)')}
              <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={2} required autoFocus />
            </label>
            <div className="actions">
              <button type="submit" className="danger">{L('أوقف', 'Suspend')}</button>
              <button type="button" className="ghost" onClick={() => setSuspending(false)}>{L('تراجع', 'Cancel')}</button>
            </div>
          </form>
        )}
        {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
      </section>
    </>
  );
}
