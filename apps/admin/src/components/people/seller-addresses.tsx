'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { addMapTiles, errorMessage, formatLibyanPhone, HANDLING_LABELS, type HandlingOption, Language, type ShopHours } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

interface Address {
  id: string;
  label: string;
  lat: number;
  lng: number;
  details: string | null;
  isDefault: boolean;
  zone: { nameAr: string; nameEn: string } | null;
  building: string | null;
  note: string | null;
  phone: string | null;
  hours: ShopHours;
  handling: HandlingOption[];
  storefront: { url: string } | null;
  limit: number;
}

type Draft = { id?: string; label: string; lat: number; lng: number; building: string; note: string; phone: string; details: string };

const TRIPOLI: [number, number] = [32.88, 13.19];
const DAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A shop's pickup places on a map, with add, edit, default and delete for the office. */
export function SellerAddresses({ lang, sellerId, canEdit }: { lang: Language; sellerId: string; canEdit: boolean }) {
  const L = makeL(lang);
  const base = `/admin/sellers/${sellerId}/addresses`;
  const [list, setList] = useState<Address[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const lf = useRef<typeof Leaflet | null>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);
  const latest = useRef({ list, draft });
  latest.current = { list, draft };

  const load = useCallback(
    () => api<Address[]>(base).then((r) => (r.ok ? setList(r.data) : setMessage({ ok: false, text: errorMessage(lang, r.error) }))),
    [base, lang],
  );
  useEffect(() => {
    void load();
  }, [load]);

  function draw() {
    const Lf = lf.current;
    const group = layer.current;
    if (!Lf || !group || !map.current) return;
    group.clearLayers();
    const { list: rows, draft: d } = latest.current;
    for (const a of rows ?? []) {
      if (d?.id === a.id) continue;
      Lf.circleMarker([a.lat, a.lng], { radius: 9, color: '#12160f', weight: 3, fillColor: a.isDefault ? '#ccf23d' : '#ffffff', fillOpacity: 1 })
        .bindTooltip(a.label, { permanent: true, direction: 'top', offset: [0, -8] })
        .addTo(group);
    }
    if (d) {
      // A text icon: the default marker image doesn't survive the bundler.
      Lf.marker([d.lat, d.lng], { draggable: true, icon: Lf.divIcon({ className: 'drag-pin', html: '📍', iconSize: [32, 32], iconAnchor: [16, 30] }) })
        .on('dragend', (e) => {
          const p = (e.target as Leaflet.Marker).getLatLng();
          setDraft((x) => (x ? { ...x, lat: p.lat, lng: p.lng } : x));
        })
        .addTo(group);
    }
  }

  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((mod) => {
      if (cancelled || !el.current || map.current) return;
      const Lf = (mod as unknown as { default: typeof Leaflet }).default ?? mod;
      lf.current = Lf;
      const m = Lf.map(el.current).setView(TRIPOLI, 12);
      addMapTiles(Lf, m);
      layer.current = Lf.layerGroup().addTo(m);
      // A click moves the pin being edited.
      m.on('click', (e: Leaflet.LeafletMouseEvent) => setDraft((x) => (x ? { ...x, lat: e.latlng.lat, lng: e.latlng.lng } : x)));
      map.current = m;
      draw();
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    draw();
    const rows = list ?? [];
    if (map.current && rows.length && lf.current && !draft) {
      map.current.fitBounds(lf.current.latLngBounds(rows.map((a) => [a.lat, a.lng] as [number, number])).pad(0.3), { maxZoom: 15 });
    }
  }, [list, draft]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const body = {
      label: draft.label,
      lat: draft.lat,
      lng: draft.lng,
      details: draft.details || undefined,
      building: draft.building || null,
      note: draft.note || null,
      phone: draft.phone || null,
    };
    const r = await api(draft.id ? `${base}/${draft.id}` : base, { method: draft.id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
    if (!r.ok) return setMessage({ ok: false, text: errorMessage(lang, r.error) });
    setDraft(null);
    setMessage({ ok: true, text: L('حُفظ. يظهر في تطبيق المحل الآن.', 'Saved. It shows in the shop’s app now.') });
    load();
  }

  async function act(path: string, method: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    const r = await api(path, { method });
    setMessage(r.ok ? null : { ok: false, text: errorMessage(lang, r.error) });
    load();
  }

  const center = (): [number, number] => {
    const c = map.current?.getCenter();
    return c ? [c.lat, c.lng] : TRIPOLI;
  };
  const hoursText = (h: ShopHours) =>
    h.length ? h.map((o) => `${(lang === 'ar' ? DAYS_AR : DAYS_EN)[o.day]} ${o.open}–${o.close}`).join(' · ') : L('بدون ساعات (مفتوح دائمًا)', 'No hours set (always open)');

  return (
    <section className="card" style={{ gridColumn: '1 / -1' }}>
      <h2>{L('عناوين الاستلام', 'Pickup addresses')}</h2>
      <div ref={el} className="zone-map" style={{ height: 320 }} />
      {list && (
        <ul className="address-list">
          {list.map((a) => (
            <li key={a.id}>
              <div>
                <b>{a.label}</b> {a.isDefault && <span className="status done">{L('الافتراضي', 'Default')}</span>}
                <span className="muted"> · {a.zone ? L(a.zone.nameAr, a.zone.nameEn) : L('خارج المناطق', 'Outside the zones')}</span>
                {a.building && <div>{a.building}</div>}
                {a.details && <div className="muted">{a.details}</div>}
                {a.note && <div>📝 {a.note}</div>}
                {a.phone && (
                  <div>
                    ☎ <bdi dir="ltr">{formatLibyanPhone(a.phone)}</bdi>
                  </div>
                )}
                <div className="muted small">{hoursText(a.hours)}</div>
                {a.handling.length > 0 && <div className="small">{a.handling.map((h) => `${HANDLING_LABELS[h].icon} ${L(HANDLING_LABELS[h].ar, HANDLING_LABELS[h].en)}`).join(' · ')}</div>}
              </div>
              {a.storefront && <img src={a.storefront.url} alt={L('واجهة المحل', 'Storefront')} className="storefront" />}
              {canEdit && (
                <div className="actions">
                  <button type="button" className="ghost" onClick={() => setDraft({ id: a.id, label: a.label, lat: a.lat, lng: a.lng, building: a.building ?? '', note: a.note ?? '', phone: a.phone ? formatLibyanPhone(a.phone) : '', details: a.details ?? '' })}>
                    {L('تعديل', 'Edit')}
                  </button>
                  {!a.isDefault && (
                    <button type="button" className="ghost" onClick={() => act(`${base}/${a.id}/default`, 'POST')}>
                      {L('اجعله الافتراضي', 'Make default')}
                    </button>
                  )}
                  <button type="button" className="danger" onClick={() => act(`${base}/${a.id}`, 'DELETE', L(`حذف "${a.label}"؟`, `Delete "${a.label}"?`))}>
                    {L('حذف', 'Delete')}
                  </button>
                </div>
              )}
            </li>
          ))}
          {list.length === 0 && <li className="muted">{L('لا عناوين محفوظة.', 'No saved addresses.')}</li>}
        </ul>
      )}
      {canEdit && !draft && list && (
        <button type="button" onClick={() => setDraft({ label: '', lat: center()[0], lng: center()[1], building: '', note: '', phone: '', details: '' })} disabled={list.length >= (list[0]?.limit ?? 3)}>
          {L('إضافة عنوان', 'Add an address')}
        </button>
      )}
      {draft && (
        <form onSubmit={save} className="settings-grid" style={{ marginBlockStart: 12 }}>
          <p className="muted" style={{ gridColumn: '1 / -1' }}>{L('اسحب الدبوس أو اضغط على الخريطة لتحديد المكان.', 'Drag the pin or click the map to set the place.')}</p>
          <label>
            {L('الاسم', 'Name')}
            <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} required maxLength={60} />
          </label>
          <label>
            {L('العمارة أو المعلم', 'Building or landmark')}
            <input value={draft.building} onChange={(e) => setDraft({ ...draft, building: e.target.value })} maxLength={80} />
          </label>
          <label>
            {L('هاتف الفرع', 'Branch phone')}
            <input inputMode="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
          </label>
          <label>
            {L('تفاصيل', 'Details')}
            <input value={draft.details} onChange={(e) => setDraft({ ...draft, details: e.target.value })} maxLength={200} />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            {L('ملاحظة دائمة للسائق', 'Standing note for the driver')}
            <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} maxLength={300} />
          </label>
          <div className="actions">
            <button type="submit">{L('حفظ', 'Save')}</button>
            <button type="button" className="ghost" onClick={() => setDraft(null)}>
              {L('إلغاء', 'Cancel')}
            </button>
          </div>
        </form>
      )}
      {message && (
        <p className={message.ok ? 'muted' : 'error'} role="status">
          {message.text}
        </p>
      )}
    </section>
  );
}
