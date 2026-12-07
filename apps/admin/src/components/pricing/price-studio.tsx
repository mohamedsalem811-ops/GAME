'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  errorMessage,
  FEE_PAYERS,
  formatLyd,
  GeoPolygon,
  Language,
  LatLng,
  lookupPrice,
  lyd,
  PARCEL_SIZES,
  PAYMENT_METHODS,
  PriceEntry,
  Quote,
  Role,
  VEHICLE_TYPES,
  VehicleType,
} from '@wasly/shared';
import { api, makeL, VEHICLE_LABEL } from '@/lib/text';
import type { MapZone } from './zone-map';
import { BulkChange } from './bulk-change';

const ZoneMap = dynamic(() => import('./zone-map').then((m) => m.ZoneMap), { ssr: false, loading: () => <div className="zone-map" /> });

interface Zone {
  id: string;
  nameAr: string;
  nameEn: string;
  color: string;
  polygon: GeoPolygon;
  active: boolean;
  sortOrder: number;
}

type Mode = 'view' | 'edit' | 'draw' | 'simulate';
type Draft = { id: string | null; nameAr: string; nameEn: string; color: string; active: boolean; sortOrder: number; ring: [number, number][] };

interface SimResult {
  pickupZone: { nameAr: string; nameEn: string } | null;
  dropZone: { nameAr: string; nameEn: string } | null;
  suggested: VehicleType | null;
  vehicles: { vehicle: VehicleType; available: boolean; quote: Quote | null }[];
}

const COLORS = ['#14B8A6', '#F59E0B', '#6366F1', '#EC4899', '#22C55E', '#0EA5E9', '#F97316', '#A855F7', '#84CC16'];
const key = (from: string, to: string, v: VehicleType) => `${from}|${to}|${v}`;

export function PriceStudio({ lang, role }: { lang: Language; role: Role }) {
  const L = makeL(lang);
  const canEdit = role === 'super_admin' || role === 'admin';
  const [zones, setZones] = useState<Zone[] | null>(null);
  const [prices, setPrices] = useState<PriceEntry[]>([]);
  const [mode, setMode] = useState<Mode>('view');
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [vehicle, setVehicle] = useState<VehicleType>('motorbike');
  const [edits, setEdits] = useState<Map<string, number | null>>(new Map());
  const [bothWays, setBothWays] = useState(true);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  /** The table after the change being set up in the bulk panel, shown in place of the saved one. */
  const [preview, setPreview] = useState<PriceEntry[] | null>(null);

  const say = (ok: boolean, text: string) => {
    setToast({ ok, text });
    setTimeout(() => setToast(null), 3500);
  };

  const load = useCallback(async () => {
    const [z, p] = await Promise.all([api<Zone[]>('/admin/zones'), api<PriceEntry[]>('/admin/prices')]);
    if (z.ok) setZones(z.data);
    if (p.ok) setPrices(p.data);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const name = (z: { nameAr: string; nameEn: string }) => (lang === 'ar' ? z.nameAr : z.nameEn);
  const active = useMemo(() => (zones ?? []).filter((z) => z.active).sort((a, b) => a.sortOrder - b.sortOrder), [zones]);
  const mapZones: MapZone[] = (zones ?? []).map((z) => ({ id: z.id, name: name(z), color: z.color, active: z.active, ring: z.polygon.coordinates[0] as [number, number][] }));

  /* ---- Zones ---- */

  function startEdit(z: Zone) {
    setSelected(z.id);
    setDraft({ id: z.id, nameAr: z.nameAr, nameEn: z.nameEn, color: z.color, active: z.active, sortOrder: z.sortOrder, ring: z.polygon.coordinates[0] as [number, number][] });
    setMode('edit');
  }

  function startDraw() {
    setSelected(null);
    setDraft({ id: null, nameAr: '', nameEn: '', color: COLORS[(zones?.length ?? 0) % COLORS.length], active: true, sortOrder: 100, ring: [] });
    setMode('draw');
  }

  async function saveZone() {
    if (!draft) return;
    const ring = draft.ring.length && draft.ring[0] !== draft.ring[draft.ring.length - 1] ? [...openRing(draft.ring), openRing(draft.ring)[0]] : draft.ring;
    const body = { nameAr: draft.nameAr, nameEn: draft.nameEn, color: draft.color, active: draft.active, sortOrder: draft.sortOrder, polygon: { type: 'Polygon', coordinates: [ring] } };
    setBusy(true);
    const res = draft.id
      ? await api(`/admin/zones/${draft.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      : await api<Zone>('/admin/zones', { method: 'POST', body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) return say(false, errorMessage(lang, res.error));
    say(true, L('حُفظت المنطقة.', 'Zone saved.'));
    setDraft(null);
    setMode('view');
    await load();
  }

  async function deleteZone() {
    if (!draft?.id || !confirm(L('حذف هذه المنطقة وأسعارها؟', 'Delete this zone and its prices?'))) return;
    const res = await api<{ deleted: boolean; deactivated: boolean }>(`/admin/zones/${draft.id}`, { method: 'DELETE' });
    if (!res.ok) return say(false, errorMessage(lang, res.error));
    say(true, res.data.deleted ? L('حُذفت المنطقة.', 'Zone deleted.') : L('عليها طلبات سابقة، فأوقفناها بدل حذفها.', 'It has past orders, so it was switched off instead.'));
    setDraft(null);
    setSelected(null);
    setMode('view');
    await load();
  }

  async function loadDraft(replace = false) {
    if (
      replace &&
      !window.confirm(
        L(
          'استبدال كل المناطق والأسعار الحالية بمسودة طرابلس الجديدة؟ تضيع أي تعديلات قمت بها عليها.',
          'Replace all current zones and prices with the new Tripoli draft? Any changes you made to them are lost.',
        ),
      )
    )
      return;
    setBusy(true);
    const res = await api<{ zones: number }>('/admin/zones/load-draft', { method: 'POST', body: JSON.stringify({ replace }) });
    setBusy(false);
    if (!res.ok) return say(false, errorMessage(lang, res.error));
    say(true, L(`رُسمت ${res.data.zones} منطقة بأسعار مبدئية.`, `${res.data.zones} zones drawn with starting prices.`));
    await load();
  }

  /* ---- Simulator ---- */

  const [sim, setSim] = useState<{ pickup: LatLng | null; drop: LatLng | null }>({ pickup: null, drop: null });
  const [simOpts, setSimOpts] = useState({ size: 'shoebox', goods: '100', paymentMethod: 'cash', feePayer: 'recipient' });
  const [simResult, setSimResult] = useState<SimResult | null>(null);

  useEffect(() => {
    if (mode !== 'simulate' || !sim.pickup || !sim.drop) return;
    const goods = Number(simOpts.goods) || 0;
    api<SimResult>('/admin/simulate', {
      method: 'POST',
      body: JSON.stringify({ pickup: sim.pickup, drop: sim.drop, size: simOpts.size, paymentMethod: simOpts.paymentMethod, feePayer: simOpts.feePayer, goodsAmount: lyd(goods) }),
    }).then((r) => r.ok && setSimResult(r.data));
  }, [mode, sim, simOpts, prices]);

  function onMapClick(p: LatLng) {
    if (mode === 'draw' && draft) setDraft({ ...draft, ring: [...draft.ring, [round(p.lng), round(p.lat)]] });
    else if (mode === 'simulate') setSim((s) => (!s.pickup || s.drop ? { pickup: p, drop: null } : { ...s, drop: p }));
  }

  /* ---- Prices ---- */

  const priceOf = (from: string, to: string) => {
    if (preview) return lookupPrice(preview, from, to, vehicle);
    const k = key(from, to, vehicle);
    if (edits.has(k)) return edits.get(k)!;
    if (bothWays && edits.has(key(to, from, vehicle))) return edits.get(key(to, from, vehicle))!;
    return lookupPrice(prices, from, to, vehicle);
  };
  const values = active.flatMap((a) => active.map((b) => priceOf(a.id, b.id))).filter((v): v is number => v !== null);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];

  function editCell(from: string, to: string, text: string) {
    const next = new Map(edits);
    const trimmed = text.trim();
    next.set(key(from, to, vehicle), trimmed === '' ? null : lyd(Number(trimmed)));
    setEdits(next);
  }

  async function savePrices() {
    const entries = [...edits].map(([k, price]) => {
      const [fromZoneId, toZoneId, v] = k.split('|');
      return { fromZoneId, toZoneId, vehicle: v, price, bothWays };
    });
    if (entries.some((e) => e.price !== null && (!Number.isFinite(e.price) || e.price < 0))) return say(false, errorMessage(lang, 'invalid_input'));
    setBusy(true);
    const res = await api('/admin/prices', { method: 'PUT', body: JSON.stringify({ entries }) });
    setBusy(false);
    if (!res.ok) return say(false, errorMessage(lang, res.error));
    say(true, L(`حُفظ ${entries.length} سعر.`, `${entries.length} prices saved.`));
    setEdits(new Map());
    await load();
  }

  if (!zones) return <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>;

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('استوديو الأسعار', 'Price studio')}</h1>
          <p className="muted">
            {L(
              'المناطق على الخريطة، وجدول الأسعار لكل منطقتين ومركبة، ومحاكي السعر. السعر المحدد في اتجاه يسري في الاتجاه المعاكس ما لم يكن له سعر خاص.',
              'Zones on the map, the price for each pair of zones and vehicle, and the price simulator. A price set one way also applies the other way unless that way has its own.',
            )}
          </p>
        </div>
        <div className="seg" role="tablist" aria-label={L('الوضع', 'Mode')}>
          <button role="tab" aria-selected={mode === 'view' || mode === 'edit' || mode === 'draw'} className={mode !== 'simulate' ? 'on' : ''} onClick={() => { setMode('view'); setDraft(null); }}>
            {L('المناطق', 'Zones')}
          </button>
          <button role="tab" aria-selected={mode === 'simulate'} className={mode === 'simulate' ? 'on' : ''} onClick={() => { setMode('simulate'); setDraft(null); setSelected(null); }}>
            {L('المحاكي', 'Simulator')}
          </button>
        </div>
      </header>

      {zones.length === 0 && (
        <section className="card empty">
          <h2>{L('لا توجد مناطق بعد', 'No zones yet')}</h2>
          <p className="muted">
            {L(
              'ابدأ بمسودة طرابلس: 21 منطقة حول الأحياء الرئيسية والضواحي، وأسعار مبدئية تبدأ من 15 دينارًا داخل المنطقة للدراجة وتزيد مع المسافة. عدّلها بعد ذلك كما تريد.',
              'Start from the Tripoli draft: 21 zones around the main neighbourhoods and suburbs, with starting prices from 15 LYD within a zone by motorbike, growing with distance. Adjust them afterwards.',
            )}
          </p>
          {role === 'super_admin' ? (
            <button onClick={() => loadDraft()} disabled={busy}>{L('ارسم مسودة طرابلس', 'Draw the Tripoli draft')}</button>
          ) : (
            <p className="muted">{L('المدير العام وحده يحمّل المسودة.', 'Only the super admin loads the draft.')}</p>
          )}
        </section>
      )}

      <div className="studio-top">
        <ZoneMap
          zones={mapZones}
          selectedId={selected}
          editRing={mode === 'edit' || mode === 'draw' ? draft?.ring ?? null : null}
          onEditRing={(ring) => draft && setDraft({ ...draft, ring })}
          onZoneClick={(id) => {
            const z = zones.find((x) => x.id === id);
            if (!z) return;
            if (canEdit && mode !== 'simulate') startEdit(z);
            else setSelected(id);
          }}
          onMapClick={onMapClick}
          pins={mode === 'simulate' ? sim : {}}
          pinLabels={{ pickup: L('أ', 'A'), drop: L('ب', 'B') }}
          cursor={mode === 'draw' || mode === 'simulate' ? 'crosshair' : 'default'}
        />

        <aside className="card side">
          {mode === 'simulate' ? (
            <Simulator L={L} lang={lang} sim={sim} opts={simOpts} setOpts={setSimOpts} result={simResult} name={name} />
          ) : draft ? (
            <div className="zone-form">
              <h2>{draft.id ? L('تعديل منطقة', 'Edit zone') : L('منطقة جديدة', 'New zone')}</h2>
              <p className="muted small">
                {mode === 'draw'
                  ? L('انقر على الخريطة لإضافة الزوايا، ثلاث على الأقل.', 'Click the map to add corners, at least three.')
                  : L('اسحب الزوايا. انقر النقاط الصغيرة لإضافة زاوية، وAlt مع النقر لحذفها.', 'Drag the corners. Click the small dots to add one, Alt+click to remove one.')}
              </p>
              <label>{L('الاسم بالعربية', 'Arabic name')}<input value={draft.nameAr} onChange={(e) => setDraft({ ...draft, nameAr: e.target.value })} dir="rtl" /></label>
              <label>{L('الاسم بالإنجليزية', 'English name')}<input value={draft.nameEn} onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })} dir="ltr" /></label>
              <div className="row2">
                <label>{L('اللون', 'Colour')}<input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} /></label>
                <label title={L('الأصغر أولًا: المنطقة الصغيرة داخل أكبر منها تأخذ رقمًا أصغر.', 'Lower first: a small zone inside a bigger one takes a lower number.')}>
                  {L('الترتيب', 'Order')}<input type="number" value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: Number(e.target.value) })} />
                </label>
              </div>
              <label className="check"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />{L('مفعّلة', 'Active')}</label>
              <div className="actions">
                <button onClick={saveZone} disabled={busy || openRing(draft.ring).length < 3 || !draft.nameAr.trim() || !draft.nameEn.trim()}>{L('حفظ', 'Save')}</button>
                <button className="ghost" onClick={() => { setDraft(null); setMode('view'); setSelected(null); }}>{L('إلغاء', 'Cancel')}</button>
                {mode === 'draw' && draft.ring.length > 0 && <button className="ghost" onClick={() => setDraft({ ...draft, ring: draft.ring.slice(0, -1) })}>{L('تراجع', 'Undo')}</button>}
                {draft.id && <button className="danger" onClick={deleteZone}>{L('حذف', 'Delete')}</button>}
              </div>
            </div>
          ) : (
            <div>
              <h2>{L('المناطق', 'Zones')} <span className="muted">({active.length})</span></h2>
              <ul className="zone-list">
                {(zones ?? []).slice().sort((a, b) => a.sortOrder - b.sortOrder).map((z) => (
                  <li key={z.id}>
                    <button className={`zone-chip ${z.active ? '' : 'off'}`} onClick={() => (canEdit ? startEdit(z) : setSelected(z.id))}>
                      <span className="dot" style={{ background: z.color }} />
                      {name(z)}
                      {!z.active && <span className="muted small"> · {L('موقوفة', 'off')}</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {canEdit && <button onClick={startDraw}>{L('ارسم منطقة جديدة', 'Draw a new zone')}</button>}
              {role === 'super_admin' && zones.length > 0 && (
                <button className="ghost" onClick={() => loadDraft(true)} disabled={busy}>
                  {L('استبدل بمسودة طرابلس الجديدة', 'Replace with the new Tripoli draft')}
                </button>
              )}
            </div>
          )}
        </aside>
      </div>

      {active.length > 0 && (
        <section className="card grid-card">
          <div className="grid-head">
            <h2>{L('جدول الأسعار', 'Price table')} <span className="muted small">{L('بالدينار، من (الصف) إلى (العمود)', 'LYD, from (row) to (column)')}</span></h2>
            <div className="grid-tools">
              {canEdit && !bulkOpen && (
                <button
                  className="ghost"
                  onClick={() => setBulkOpen(true)}
                  disabled={edits.size > 0}
                  title={edits.size > 0 ? L('احفظ تغييراتك أو تجاهلها أولًا.', 'Save or discard your changes first.') : undefined}
                >
                  {L('تغيير الأسعار دفعة واحدة', 'Change prices at once')}
                </button>
              )}
              <div className="seg" role="tablist" aria-label={L('المركبة', 'Vehicle')}>
                {VEHICLE_TYPES.map((v) => (
                  <button key={v} role="tab" aria-selected={vehicle === v} className={vehicle === v ? 'on' : ''} onClick={() => setVehicle(v)}>
                    {L(...VEHICLE_LABEL[v])}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {bulkOpen && (
            <BulkChange
              lang={lang}
              zones={active}
              prices={prices}
              onPreview={setPreview}
              onClose={() => setBulkOpen(false)}
              onApplied={async (n) => {
                setBulkOpen(false);
                say(true, L(`تغيّر ${n} سعر.`, `${n} prices changed.`));
                await load();
              }}
            />
          )}
          <div className="grid-scroll">
            <table className="price-grid">
              <thead>
                <tr>
                  <th />
                  {active.map((z) => <th key={z.id} scope="col"><span className="vert">{name(z)}</span></th>)}
                </tr>
              </thead>
              <tbody>
                {active.map((a) => (
                  <tr key={a.id}>
                    <th scope="row"><span className="dot" style={{ background: a.color }} />{name(a)}</th>
                    {active.map((b) => {
                      const v = priceOf(a.id, b.id);
                      const edited = preview ? v !== lookupPrice(prices, a.id, b.id, vehicle) : edits.has(key(a.id, b.id, vehicle));
                      const t = v === null || hi === lo ? 0 : (v - lo) / (hi - lo);
                      return (
                        <td key={b.id} style={{ background: v === null ? 'var(--danger-soft)' : heat(t) }} className={edited ? 'edited' : ''}>
                          {canEdit && !preview ? (
                            <input
                              aria-label={`${name(a)} → ${name(b)}`}
                              inputMode="decimal"
                              defaultValue={v === null ? '' : formatLyd(v)}
                              key={`${vehicle}-${v}`}
                              onBlur={(e) => {
                                const now = e.target.value.trim();
                                if (now !== (v === null ? '' : formatLyd(v))) editCell(a.id, b.id, now);
                              }}
                            />
                          ) : (
                            <span>{v === null ? '—' : formatLyd(v)}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canEdit && !bulkOpen && (
            <div className="grid-foot">
              <label className="check"><input type="checkbox" checked={bothWays} onChange={(e) => setBothWays(e.target.checked)} />{L('نفس السعر في الاتجاهين', 'Same price both ways')}</label>
              <span className="muted small">{L('الخانة الفارغة تعني: لا نوصّل بين المنطقتين بهذه المركبة.', 'An empty cell means no delivery between those zones with this vehicle.')}</span>
              <span className="spacer" />
              {edits.size > 0 && <button className="ghost" onClick={() => setEdits(new Map())}>{L('تجاهل التغييرات', 'Discard')}</button>}
              <button onClick={savePrices} disabled={busy || edits.size === 0}>{L(`حفظ ${edits.size} تغيير`, `Save ${edits.size} change${edits.size === 1 ? '' : 's'}`)}</button>
            </div>
          )}
        </section>
      )}

      {toast && <div className={`toast ${toast.ok ? '' : 'bad'}`} role="status">{toast.text}</div>}
    </div>
  );
}

function Simulator({
  L,
  lang,
  sim,
  opts,
  setOpts,
  result,
  name,
}: {
  L: ReturnType<typeof makeL>;
  lang: Language;
  sim: { pickup: LatLng | null; drop: LatLng | null };
  opts: { size: string; goods: string; paymentMethod: string; feePayer: string };
  setOpts: (o: { size: string; goods: string; paymentMethod: string; feePayer: string }) => void;
  result: SimResult | null;
  name: (z: { nameAr: string; nameEn: string }) => string;
}) {
  const SIZE: Record<string, [string, string]> = { envelope: ['ظرف', 'Envelope'], shoebox: ['علبة حذاء', 'Shoebox'], suitcase: ['حقيبة', 'Suitcase'], fridge: ['ثلاجة', 'Fridge'], pallet: ['منصّة', 'Pallet'] };
  const PAY: Record<string, [string, string]> = { cash: ['نقدًا عند الاستلام', 'Cash on delivery'], transfer: ['تحويل مصرفي', 'Bank transfer'], prepaid: ['مدفوع مسبقًا', 'Already paid'] };
  const WHO: Record<string, [string, string]> = { recipient: ['المستلم', 'Recipient'], seller: ['التاجر', 'Seller'] };
  return (
    <div className="sim">
      <h2>{L('محاكي السعر', 'Price simulator')}</h2>
      <p className="muted small">
        {!sim.pickup ? L('انقر على الخريطة لنقطة الاستلام (أ).', 'Click the map for the pickup (A).') : !sim.drop ? L('والآن نقطة التسليم (ب).', 'Now the drop-off (B).') : L('انقر مجددًا لتبدأ من جديد.', 'Click again to start over.')}
      </p>
      <div className="row2">
        <label>{L('الطرد', 'Parcel')}<select value={opts.size} onChange={(e) => setOpts({ ...opts, size: e.target.value })}>{PARCEL_SIZES.map((s) => <option key={s} value={s}>{L(...SIZE[s])}</option>)}</select></label>
        <label>{L('ثمن البضاعة', 'Goods price')}<input inputMode="decimal" value={opts.goods} onChange={(e) => setOpts({ ...opts, goods: e.target.value })} dir="ltr" /></label>
        <label>{L('الدفع', 'Payment')}<select value={opts.paymentMethod} onChange={(e) => setOpts({ ...opts, paymentMethod: e.target.value })}>{PAYMENT_METHODS.map((p) => <option key={p} value={p}>{L(...PAY[p])}</option>)}</select></label>
        <label>{L('رسوم التوصيل على', 'Fee paid by')}<select value={opts.feePayer} onChange={(e) => setOpts({ ...opts, feePayer: e.target.value })}>{FEE_PAYERS.map((p) => <option key={p} value={p}>{L(...WHO[p])}</option>)}</select></label>
      </div>
      {result && sim.drop && (
        <>
          <p className="route">
            <b>{result.pickupZone ? name(result.pickupZone) : L('خارج المناطق', 'Outside zones')}</b> → <b>{result.dropZone ? name(result.dropZone) : L('خارج المناطق', 'Outside zones')}</b>
          </p>
          {result.vehicles.length > 0 && (
            <table className="sim-table">
              <thead>
                <tr>
                  <th>{L('المركبة', 'Vehicle')}</th>
                  <th>{L('التوصيل', 'Delivery')}</th>
                  <th>{L('يحصّل السائق', 'Driver collects')}</th>
                  <th>{L('للسائق', 'Driver keeps')}</th>
                  <th>{L('لوصّلي', 'Wasly keeps')}</th>
                  <th>{L('للتاجر', 'Seller gets')}</th>
                </tr>
              </thead>
              <tbody>
                {result.vehicles.map((v) => (
                  <tr key={v.vehicle} className={v.vehicle === result.suggested ? 'suggested' : ''}>
                    <td>{L(...VEHICLE_LABEL[v.vehicle])}{v.vehicle === result.suggested && <span className="tag">{L('مقترحة', 'suggested')}</span>}</td>
                    {v.quote ? (
                      [v.quote.delivery, v.quote.driverCollects, v.quote.driverShare, v.quote.platformKeeps, v.quote.sellerReceives].map((n, i) => <td key={i} className="num">{formatLyd(n)}</td>)
                    ) : (
                      <td colSpan={5} className="muted small">{L('غير متاحة لهذا الطرد أو بلا سعر', 'Not available for this parcel, or no price')}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted small">{lang === 'ar' ? 'المبالغ بالدينار الليبي.' : 'Amounts in LYD.'}</p>
        </>
      )}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;
const openRing = (ring: [number, number][]) =>
  ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;

/** Near-white for cheap, hi-vis volt for expensive. */
function heat(t: number) {
  const a = [246, 247, 242];
  const b = [214, 242, 110];
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * t));
  return `rgb(${c.join(',')})`;
}
