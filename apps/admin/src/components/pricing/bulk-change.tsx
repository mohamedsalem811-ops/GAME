'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  applyPriceChange,
  countPriceChanges,
  errorMessage,
  formatLyd,
  GeoPolygon,
  Language,
  lyd,
  polygonCentroid,
  PriceChange,
  priceChangeSchema,
  PriceEntry,
  PriceRule,
  VEHICLE_TYPES,
  VehicleType,
} from '@wasly/shared';
import { api, makeL, VEHICLE_LABEL } from '@/lib/text';

type Kind = 'percent' | 'rule';
interface RuleForm {
  basePrice: string;
  perKm: string;
  maxPrice: string;
  car: string;
  van: string;
  truck: string;
}

const toForm = (r: PriceRule): RuleForm => ({
  basePrice: formatLyd(r.basePrice),
  perKm: formatLyd(r.perKm),
  maxPrice: formatLyd(r.maxPrice),
  car: String(r.factors.car),
  van: String(r.factors.van),
  truck: String(r.factors.truck),
});

const num = (s: string) => (s.trim() === '' ? NaN : Number(s.trim().replace(',', '.')));

/**
 * Changes the whole price table at once: by a percent, or from the distance
 * rule. The new prices show in the table below before anything is saved.
 */
export function BulkChange({
  lang,
  zones,
  prices,
  onPreview,
  onClose,
  onApplied,
}: {
  lang: Language;
  /** Active zones, in order. */
  zones: { id: string; polygon: GeoPolygon }[];
  prices: PriceEntry[];
  onPreview: (table: PriceEntry[] | null) => void;
  onClose: () => void;
  onApplied: (changed: number) => void;
}) {
  const L = makeL(lang);
  const [kind, setKind] = useState<Kind>('percent');
  const [percent, setPercent] = useState('10');
  const [vehicles, setVehicles] = useState<VehicleType[]>([...VEHICLE_TYPES]);
  const [rule, setRule] = useState<PriceRule | null>(null);
  const [form, setForm] = useState<RuleForm | null>(null);
  const [mode, setMode] = useState<'all' | 'missing'>('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<PriceRule>('/admin/prices/rule').then((r) => {
      if (!r.ok) return;
      setRule(r.data);
      setForm(toForm(r.data));
    });
  }, []);

  const change = useMemo<PriceChange | null>(() => {
    const raw =
      kind === 'percent'
        ? { kind, percent: num(percent), vehicles }
        : rule && form
          ? {
              kind,
              mode,
              rule: {
                ...rule,
                basePrice: lyd(num(form.basePrice)),
                perKm: lyd(num(form.perKm)),
                maxPrice: lyd(num(form.maxPrice)),
                factors: { ...rule.factors, car: num(form.car), van: num(form.van), truck: num(form.truck) },
              },
            }
          : null;
    const parsed = priceChangeSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }, [kind, percent, vehicles, rule, form, mode]);

  const centred = useMemo(() => zones.map((z) => ({ id: z.id, centre: polygonCentroid(z.polygon) })), [zones]);
  const after = useMemo(() => (change ? applyPriceChange(prices, centred, change) : null), [change, prices, centred]);
  const changed = after ? countPriceChanges(prices, after, centred.map((z) => z.id)) : 0;

  useEffect(() => onPreview(after), [after, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  async function apply() {
    if (!change || !changed) return;
    if (
      change.kind === 'rule' &&
      change.mode === 'all' &&
      !window.confirm(
        L(
          `سيتغير ${changed} سعر، ومنها أي سعر عدّلته يدويًا. متابعة؟`,
          `${changed} prices will change, including any you set by hand. Continue?`,
        ),
      )
    )
      return;
    setBusy(true);
    setError(null);
    const res = await api<{ changed: number }>('/admin/prices/change', { method: 'POST', body: JSON.stringify(change) });
    setBusy(false);
    if (!res.ok) return setError(errorMessage(lang, res.error));
    onApplied(res.data.changed);
  }

  const field = (k: keyof RuleForm, label: string, hint: string, unit: string) =>
    form && (
      <label>
        {label}
        <span className="input-unit">
          <input inputMode="decimal" dir="ltr" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          <span>{unit}</span>
        </span>
        <span className="hint">{hint}</span>
      </label>
    );
  const LYD = L('د.ل', 'LYD');

  return (
    <section className="bulk" aria-label={L('تغيير الأسعار دفعة واحدة', 'Change prices at once')}>
      <div className="bulk-head">
        <h3>{L('تغيير الأسعار دفعة واحدة', 'Change prices at once')}</h3>
        <div className="seg" role="tablist" aria-label={L('الطريقة', 'Method')}>
          <button role="tab" aria-selected={kind === 'percent'} className={kind === 'percent' ? 'on' : ''} onClick={() => setKind('percent')}>
            {L('بنسبة مئوية', 'By a percent')}
          </button>
          <button role="tab" aria-selected={kind === 'rule'} className={kind === 'rule' ? 'on' : ''} onClick={() => setKind('rule')}>
            {L('بقاعدة المسافة', 'By the distance rule')}
          </button>
        </div>
      </div>

      {kind === 'percent' ? (
        <div className="settings-grid">
          <label>
            {L('النسبة', 'Percent')}
            <span className="input-unit">
              <input inputMode="decimal" dir="ltr" value={percent} onChange={(e) => setPercent(e.target.value)} />
              <span>%</span>
            </span>
            <span className="hint">
              {L(
                '10 ترفع كل سعر بعُشره، و‎-10 تخفّضه بعُشره. يُقرَّب كل سعر لأقرب نصف دينار.',
                '10 raises every price by a tenth, -10 lowers it by a tenth. Each price is rounded to the nearest half dinar.',
              )}
            </span>
          </label>
          <fieldset className="bulk-vehicles">
            <legend>{L('على أسعار', 'Applies to')}</legend>
            {VEHICLE_TYPES.map((v) => (
              <label key={v} className="check">
                <input
                  type="checkbox"
                  checked={vehicles.includes(v)}
                  onChange={(e) => setVehicles(e.target.checked ? VEHICLE_TYPES.filter((x) => x === v || vehicles.includes(x)) : vehicles.filter((x) => x !== v))}
                />
                {L(...VEHICLE_LABEL[v])}
              </label>
            ))}
          </fieldset>
        </div>
      ) : !form ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          <div className="settings-grid">
            {field('basePrice', L('سعر البداية', 'Starting price'), L('بالدراجة داخل المنطقة نفسها، وهو أقل سعر.', 'By motorbike within one zone; the lowest price.'), LYD)}
            {field('perKm', L('لكل كيلومتر', 'Per km'), L('يُضاف لكل كيلومتر بخط مستقيم بين مركزي المنطقتين.', 'Added for each km in a straight line between the two zone centres.'), LYD)}
            {field('maxPrice', L('أعلى سعر بالدراجة', 'Highest motorbike price'), L('مهما بعدت المسافة.', 'However far the distance.'), LYD)}
            {field('car', L('السيارة', 'Car'), L('مضاعف سعر الدراجة.', 'Times the motorbike price.'), '×')}
            {field('van', L('الفان', 'Van'), L('مضاعف سعر الدراجة.', 'Times the motorbike price.'), '×')}
            {field('truck', L('الشاحنة', 'Truck'), L('مضاعف سعر الدراجة.', 'Times the motorbike price.'), '×')}
          </div>
          <div className="bulk-modes" role="radiogroup" aria-label={L('ماذا يتغير', 'What changes')}>
            <label className="check">
              <input type="radio" name="bulk-mode" checked={mode === 'all'} onChange={() => setMode('all')} />
              {L('كل الأسعار تتبع القاعدة، ومنها ما عدّلته يدويًا', 'Every price follows the rule, including those set by hand')}
            </label>
            <label className="check">
              <input type="radio" name="bulk-mode" checked={mode === 'missing'} onChange={() => setMode('missing')} />
              {L('املأ الخانات الفارغة فقط، مثل خانات منطقة جديدة', 'Fill empty cells only, such as a new zone’s')}
            </label>
          </div>
        </>
      )}

      <div className="grid-foot">
        <span className={change ? 'small' : 'small bad-text'} role="status">
          {!change
            ? kind === 'rule' && form && num(form.maxPrice) < num(form.basePrice)
              ? L('أعلى سعر يجب ألا يقل عن سعر البداية.', 'The highest price cannot be below the starting price.')
              : L('أكمل الحقول بأرقام صحيحة.', 'Fill in the fields with valid numbers.')
            : changed
              ? L(`سيتغير ${changed} سعر. الجدول بالأسفل يعرض الأسعار الجديدة، والمتغيّر منها محاط بإطار.`, `${changed} prices will change. The table below shows the new prices, with the changed ones outlined.`)
              : L('لن يتغير أي سعر.', 'No price changes.')}
        </span>
        {error && <span className="small bad-text">{error}</span>}
        <span className="spacer" />
        <button className="ghost" onClick={onClose}>{L('إلغاء', 'Cancel')}</button>
        <button onClick={apply} disabled={busy || !change || !changed}>
          {L(`طبّق على ${changed} سعر`, `Apply to ${changed} price${changed === 1 ? '' : 's'}`)}
        </button>
      </div>
    </section>
  );
}
