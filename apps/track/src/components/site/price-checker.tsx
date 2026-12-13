'use client';

import { useEffect, useState } from 'react';
import { formatLyd, type SitePrice, type VehicleType } from '@wasly/shared';

type Zone = { id: string; nameAr: string; nameEn: string };

/** The fixed price between two zones for a vehicle, the same as the app shows. */
export function PriceChecker({ zones, ar }: { zones: Zone[]; ar: boolean }) {
  const L = (a: string, e: string) => (ar ? a : e);
  const VEHICLES: [VehicleType, string][] = [
    ['motorbike', L('دراجة نارية', 'Motorbike')],
    ['car', L('سيارة', 'Car')],
    ['van', L('فان أو بيك أب', 'Van or pickup')],
    ['truck', L('شاحنة', 'Truck')],
  ];
  const [from, setFrom] = useState(zones[0]?.id ?? '');
  const [to, setTo] = useState(zones[1]?.id ?? zones[0]?.id ?? '');
  const [vehicle, setVehicle] = useState<VehicleType>('motorbike');
  const [price, setPrice] = useState<number | null | undefined>(undefined);
  const name = (id: string) => {
    const z = zones.find((x) => x.id === id);
    return z ? (ar ? z.nameAr : z.nameEn) : '';
  };

  useEffect(() => {
    if (!from || !to) return;
    let live = true;
    setPrice(undefined);
    fetch(`/api/site/price?from=${from}&to=${to}&vehicle=${vehicle}`)
      .then((r): Promise<Pick<SitePrice, 'price'>> => (r.ok ? r.json() : Promise.resolve({ price: null })))
      .then((r) => live && setPrice(r.price))
      .catch(() => live && setPrice(null));
    return () => {
      live = false;
    };
  }, [from, to, vehicle]);

  return (
    <div className="site-card price-box">
      <div className="site-row">
        <label>
          {L('من', 'From')}
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>{ar ? z.nameAr : z.nameEn}</option>
            ))}
          </select>
        </label>
        <label>
          {L('إلى', 'To')}
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>{ar ? z.nameAr : z.nameEn}</option>
            ))}
          </select>
        </label>
      </div>
      <div role="radiogroup" aria-label={L('المركبة', 'Vehicle')} className="site-pills">
        {VEHICLES.map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={v === vehicle} className={v === vehicle ? 'pill on' : 'pill'} onClick={() => setVehicle(v)}>
            {label}
          </button>
        ))}
      </div>
      <div className="price-result" aria-live="polite">
        <span>
          {L(`من ${name(from)} إلى ${name(to)}`, `From ${name(from)} to ${name(to)}`)} · {VEHICLES.find((v) => v[0] === vehicle)![1]}
        </span>
        <strong>
          {price === undefined ? '…' : price === null ? L('غير متاح', 'Not available') : `${formatLyd(price)} ${L('د.ل', 'LYD')}`}
        </strong>
      </div>
      <p className="hint">{L('سعر التوصيل فقط، قبل أي رسوم انتظار أو إرجاع. التطبيق يعرض السعر النهائي قبل التأكيد.', 'Delivery price only, before any waiting or return fees. The app shows the final price before you confirm.')}</p>
    </div>
  );
}
