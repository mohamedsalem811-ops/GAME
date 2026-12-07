'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BRAND_COLORS, MARK_PATHS } from '@wasly/shared';
import './tower.css';

type Severity = 'urgent' | 'soon' | 'watch';

interface Exception {
  id: string;
  severity: Severity;
  kind: 'noDriver' | 'cashLimit' | 'failed' | 'latePickup' | 'pinMissing';
  title: string;
  detail: string;
  zone: string;
  minutes: number;
  at: { x: number; y: number };
  actions: string[];
  timeline: string[];
}

/** Sample exceptions: the inbox only shows what needs a person. Everything else runs by itself. */
const EXCEPTIONS: Exception[] = [
  {
    id: 'WS-4822',
    severity: 'urgent',
    kind: 'noDriver',
    title: 'لا سائق منذ 6 دقائق',
    detail: 'ظرف من «بيت العطور» إلى حي الأندلس. رفضه سائقان، والثالث لم يرد.',
    zone: 'حي الأندلس',
    minutes: 6,
    at: { x: 235, y: 180 },
    actions: ['ارفع السعر 3 د.ل', 'أسنده إلى سائق', 'اتصل بالتاجر'],
    timeline: ['2:31 أنشأ التاجر الطلب', '2:31 عرض على مصطفى · رفض (بعيد)', '2:33 عرض على سالم · رفض', '2:35 عرض على أحمد · لم يرد'],
  },
  {
    id: 'DRV-017',
    severity: 'urgent',
    kind: 'cashLimit',
    title: 'مصطفى تجاوز حد الكاش',
    detail: 'معه 520 د.ل من حد 500. أوقفنا عنه الطلبات التي فيها كاش.',
    zone: 'بن عاشور',
    minutes: 14,
    at: { x: 420, y: 210 },
    actions: ['اتصل به ليأتي للمكتب', 'ارفع حده مؤقتًا'],
    timeline: ['1:58 سلّم طلب WS-4810 وجمع 95 د.ل', '2:24 سلّم طلب WS-4815 وجمع 160 د.ل', '2:24 تجاوز الحد · أُوقفت طلبات الكاش'],
  },
  {
    id: 'WS-4815',
    severity: 'soon',
    kind: 'failed',
    title: 'تعذّر التسليم، بانتظار قرار التاجر',
    detail: 'اتصل السائق 3 مرات وانتظر 10 دقائق وصوّر المكان. التاجر لم يختر بعد.',
    zone: 'بن عاشور',
    minutes: 25,
    at: { x: 455, y: 225 },
    actions: ['ذكّر التاجر', 'أرجعه للتاجر'],
    timeline: ['2:10 اتصال 1 · لا رد', '2:14 اتصال 2 · لا رد', '2:19 اتصال 3 · لا رد', '2:20 صورة الباب', '2:21 أُبلغ التاجر'],
  },
  {
    id: 'WS-4819',
    severity: 'soon',
    kind: 'latePickup',
    title: 'الاستلام متأخر 12 دقيقة',
    detail: 'علي عند «متجر سارة» منذ 15 دقيقة، والطلب لم يجهز.',
    zone: 'الظهرة',
    minutes: 15,
    at: { x: 385, y: 145 },
    actions: ['اتصل بالمتجر', 'أعد العرض لسائق آخر'],
    timeline: ['2:20 قبل علي الطلب', '2:26 وصل علي للمتجر', '2:41 ما زال ينتظر'],
  },
  {
    id: 'WS-4824',
    severity: 'watch',
    kind: 'pinMissing',
    title: 'الزبون لم يحدد موقعه',
    detail: 'أُرسل الرابط منذ 20 دقيقة. المعلم المكتوب: «قرب سوق الثلاثاء».',
    zone: 'وسط المدينة',
    minutes: 20,
    at: { x: 318, y: 140 },
    actions: ['أرسل الرابط مرة أخرى', 'اتصل بالزبون'],
    timeline: ['2:21 أنشأ التاجر الطلب مع طلب الموقع', '2:21 أُرسلت رسالة الرابط'],
  },
];

const ZONES = [
  { name: 'جنزور', d: 'M20 95 L150 110 L150 210 L20 200 Z', load: 0.3, l: [85, 175] },
  { name: 'حي الأندلس', d: 'M150 110 L270 125 L270 230 L150 210 Z', load: 0.9, l: [205, 140] },
  { name: 'وسط المدينة', d: 'M270 125 L340 120 L340 175 L270 175 Z', load: 0.6, l: [305, 168] },
  { name: 'الظهرة', d: 'M340 120 L400 122 L400 175 L340 175 Z', load: 0.7, l: [370, 168] },
  { name: 'بن عاشور', d: 'M400 175 L480 180 L480 262 L380 255 L380 175 Z', load: 0.85, l: [430, 252] },
  { name: 'سوق الجمعة', d: 'M400 122 L520 118 L520 180 L480 180 L400 175 Z', load: 0.5, l: [462, 140] },
  { name: 'قرجي', d: 'M270 175 L380 175 L380 255 L270 230 Z', load: 0.4, l: [325, 238] },
  { name: 'عين زارة', d: 'M270 230 L380 255 L480 262 L470 330 L260 320 Z', load: 0.2, l: [370, 305] },
  { name: 'تاجوراء', d: 'M520 118 L660 105 L660 200 L520 180 Z', load: 0.35, l: [590, 185] },
];

const DRIVERS = [
  { x: 80, y: 140 }, { x: 115, y: 150 }, { x: 290, y: 138 }, { x: 365, y: 135 }, { x: 410, y: 205 },
  { x: 495, y: 160 }, { x: 440, y: 160 }, { x: 560, y: 140 }, { x: 300, y: 200 }, { x: 340, y: 205 },
  { x: 320, y: 285 }, { x: 420, y: 290 }, { x: 620, y: 150 }, { x: 175, y: 185 },
];

const SEARCHABLE = [
  ...EXCEPTIONS.map((e) => ({ id: e.id, label: `${e.id} · ${e.title}`, kind: 'طلب' })),
  { id: 'DRV-004', label: 'علي · دراجة · متاح', kind: 'سائق' },
  { id: 'DRV-011', label: 'سالم · سيارة · في رحلة', kind: 'سائق' },
  { id: 'SLR-102', label: 'لينا بوتيك · حي دمشق', kind: 'تاجر' },
  { id: 'SLR-087', label: 'بيت العطور · الظهرة', kind: 'تاجر' },
  { id: 'WS-4809', label: 'WS-4809 · هدى · تم التسليم', kind: 'طلب' },
];

const SEVERITY: Record<Severity, { word: string; cls: string }> = {
  urgent: { word: 'عاجل', cls: 'sev-urgent' },
  soon: { word: 'قريبًا', cls: 'sev-soon' },
  watch: { word: 'للمتابعة', cls: 'sev-watch' },
};

function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox={MARK_PATHS.viewBox} aria-hidden="true">
      <circle {...MARK_PATHS.tyre} fill="none" stroke={BRAND_COLORS.volt} strokeWidth={MARK_PATHS.width} />
      <path d={MARK_PATHS.road} fill="none" stroke={BRAND_COLORS.volt} strokeWidth={MARK_PATHS.width} strokeLinecap="round" />
      <circle {...MARK_PATHS.hub} fill="#fff" />
      <path d={MARK_PATHS.speed} stroke={BRAND_COLORS.volt} strokeWidth={MARK_PATHS.speedWidth} strokeLinecap="round" />
    </svg>
  );
}

export function ControlTower() {
  const [items, setItems] = useState(EXCEPTIONS);
  const [selected, setSelected] = useState<string | null>(EXCEPTIONS[0].id);
  const [toast, setToast] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette(true);
      }
      if (e.key === 'Escape') setPalette(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (palette) setTimeout(() => inputRef.current?.focus(), 0);
  }, [palette]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const current = items.find((e) => e.id === selected) ?? null;
  const results = useMemo(
    () => SEARCHABLE.filter((s) => !query || s.label.includes(query) || s.id.toLowerCase().includes(query.toLowerCase())),
    [query],
  );

  function act(e: Exception, action: string) {
    setItems((list) => list.filter((x) => x.id !== e.id));
    setSelected(null);
    setToast(`${action} · ${e.id}`);
  }

  return (
    <div className="tower">
      <header className="tower-top">
        <div className="row">
          <Mark />
          <strong className="tower-title">برج المراقبة</strong>
          <span className="proto-badge">نموذج · بيانات تجريبية</span>
        </div>
        <button className="search-btn" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
          ابحث عن طلب أو سائق أو تاجر
          <kbd dir="ltr">Ctrl K</kbd>
        </button>
      </header>

      <section className="kpis" aria-label="الآن في طرابلس">
        <Kpi label="طلبات نشطة" value="23" />
        <Kpi label="سائقون متاحون" value="14" />
        <Kpi label="متوسط وقت الاستلام" value="7 د" note="الهدف أقل من 10" />
        <Kpi label="كاش مع السائقين" value="4,820 د.ل" accent />
      </section>

      <div className="tower-main">
        <section className="inbox" aria-labelledby="inbox-title">
          <div className="row between">
            <h2 id="inbox-title">تحتاج تدخّلك</h2>
            <span className="count">{items.length}</span>
          </div>
          {items.length === 0 && <p className="muted">لا شيء يحتاجك الآن. كل الطلبات تسير وحدها.</p>}
          <ul>
            {items.map((e) => (
              <li key={e.id}>
                <button className={`inbox-item ${selected === e.id ? 'is-selected' : ''}`} onClick={() => setSelected(e.id)} aria-pressed={selected === e.id}>
                  <span className={`sev ${SEVERITY[e.severity].cls}`}>
                    <SevIcon severity={e.severity} /> {SEVERITY[e.severity].word}
                  </span>
                  <span className="inbox-title">{e.title}</span>
                  <span className="muted small">
                    <bdi dir="ltr">{e.id}</bdi> · {e.zone} · منذ {e.minutes} د
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="map-panel" aria-label="خريطة طرابلس">
          <svg viewBox="0 0 680 340" role="img" aria-label="الطلب على السائقين حسب المنطقة">
            <rect width="680" height="340" fill="#E9EFEC" />
            <path d="M0 0 H680 V100 C600 108 540 112 480 116 C400 120 330 116 260 120 C180 112 90 96 0 90 Z" fill="#CFE6EE" />
            <text x="340" y="50" textAnchor="middle" fontSize="14" fill="#4D7684">البحر المتوسط</text>
            {ZONES.map((z) => (
              <g key={z.name}>
                <path d={z.d} fill={z.load > 0.8 ? '#FDE2C3' : z.load > 0.55 ? '#FCEFD9' : '#DCEFE9'} stroke="#fff" strokeWidth="3" />
              </g>
            ))}
            {ZONES.map((z) => (
              <text
                key={z.name}
                x={z.l[0]}
                y={z.l[1]}
                textAnchor="middle"
                fontSize="12"
                fontWeight={600}
                fill="#3A4A47"
                stroke="#FFFFFF"
                strokeWidth="3"
                paintOrder="stroke"
              >
                {z.name}
              </text>
            ))}
            {DRIVERS.map((d, i) => (
              <circle key={i} cx={d.x} cy={d.y} r="5" fill={BRAND_COLORS.olive} stroke="#fff" strokeWidth="2" />
            ))}
            {items.map((e) => (
              <g key={e.id} transform={`translate(${e.at.x} ${e.at.y})`} onClick={() => setSelected(e.id)} style={{ cursor: 'pointer' }}>
                {selected === e.id && <circle r="20" fill="none" stroke={BRAND_COLORS.ink} strokeWidth="2" strokeDasharray="4 3" />}
                <circle r="11" fill={e.severity === 'urgent' ? '#B91C1C' : e.severity === 'soon' ? '#B45309' : '#1D4ED8'} stroke="#fff" strokeWidth="2.5" />
                <text y="4.5" textAnchor="middle" fontSize="13" fontWeight={700} fill="#fff">
                  !
                </text>
              </g>
            ))}
          </svg>
          <div className="legend small">
            <span><i style={{ background: BRAND_COLORS.olive }} /> سائق متاح</span>
            <span><i style={{ background: '#FDE2C3' }} /> طلب أكثر من السائقين</span>
            <span><i style={{ background: '#DCEFE9' }} /> سائقون كفاية</span>
          </div>

          {current && (
            <article className="detail" aria-live="polite">
              <div className="row between">
                <span className={`sev ${SEVERITY[current.severity].cls}`}>
                  <SevIcon severity={current.severity} /> {SEVERITY[current.severity].word}
                </span>
                <bdi dir="ltr" className="muted">{current.id}</bdi>
              </div>
              <h3>{current.title}</h3>
              <p>{current.detail}</p>
              <ol className="timeline">
                {current.timeline.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
              <div className="actions">
                {current.actions.map((a, i) => (
                  <button key={a} className={i === 0 ? 'btn-primary' : 'btn-secondary'} onClick={() => act(current, a)}>
                    {a}
                  </button>
                ))}
              </div>
            </article>
          )}
        </section>
      </div>

      {palette && (
        <div className="palette-backdrop" onClick={() => setPalette(false)}>
          <div className="palette" role="dialog" aria-modal="true" aria-label="بحث" onClick={(e) => e.stopPropagation()}>
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="رقم طلب، اسم سائق، اسم متجر…"
              aria-label="بحث"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && results[0]) {
                  const hit = items.find((x) => x.id === results[0].id);
                  if (hit) setSelected(hit.id);
                  setToast(`فُتح ${results[0].label}`);
                  setPalette(false);
                }
              }}
            />
            <ul>
              {results.map((r) => (
                <li key={r.id}>
                  <button
                    onClick={() => {
                      const hit = items.find((x) => x.id === r.id);
                      if (hit) setSelected(hit.id);
                      setToast(`فُتح ${r.label}`);
                      setPalette(false);
                    }}
                  >
                    <span className="kind">{r.kind}</span> {r.label}
                  </button>
                </li>
              ))}
              {results.length === 0 && <li className="muted">لا نتائج</li>}
            </ul>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          ✓ {toast}
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, note, accent }: { label: string; value: string; note?: string; accent?: boolean }) {
  return (
    <div className={`kpi ${accent ? 'kpi-accent' : ''}`}>
      <span className="small">{label}</span>
      <strong>{value}</strong>
      {note && <span className="small">{note}</span>}
    </div>
  );
}

function SevIcon({ severity }: { severity: Severity }) {
  const d = severity === 'urgent' ? 'M12 3.5l9.5 16.5h-19zM12 10v4.5M12 17.2v.3' : severity === 'soon' ? 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2' : 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5h4';
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
