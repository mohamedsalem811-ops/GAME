'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { distanceMeters, errorMessage, formatLibyanPhone, Language, ltrIsolate, TowerDriver, TowerView } from '@wasly/shared';
import { api, makeL, VEHICLE_LABEL } from '@/lib/text';

interface Props {
  lang: Language;
  order: { id: string; status: string; driverId: string | null; pickup: { lat: number; lng: number }; vehicle: string };
  /** Drivers already loaded by the tower; the order page loads them itself. */
  drivers?: TowerDriver[];
  onDone?: () => void;
}

/**
 * Give an order to a driver by hand, or take it off its driver before pickup.
 * Free drivers with the right vehicle come first, nearest first.
 */
export function AssignDriver({ lang, order, drivers: given, onDone }: Props) {
  const L = makeL(lang);
  const router = useRouter();
  const [loaded, setLoaded] = useState<TowerDriver[] | null>(null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const drivers = given ?? loaded;

  useEffect(() => {
    if (given) return;
    api<TowerView>('/admin/tower').then((r) => setLoaded(r.ok ? r.data.drivers : []));
  }, [given]);

  const options = useMemo(() => {
    if (!drivers) return [];
    return drivers
      .filter((d) => d.id !== order.driverId)
      .map((d) => ({
        d,
        km: d.lat != null && d.lng != null ? distanceMeters(order.pickup, { lat: d.lat, lng: d.lng }) / 1000 : null,
        free: d.online && !d.orderId && !d.blocked,
        fits: d.vehicle === order.vehicle,
      }))
      .sort((a, b) => Number(b.free && b.fits) - Number(a.free && a.fits) || (a.km ?? 999) - (b.km ?? 999));
  }, [drivers, order]);

  if (order.status !== 'pending' && order.status !== 'assigned') return null;

  async function run(path: string, body?: object) {
    setBusy(true);
    setMessage(null);
    const res = await api(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
    setBusy(false);
    if (!res.ok) return setMessage({ ok: false, text: errorMessage(lang, res.error) });
    setMessage({ ok: true, text: L('تم. أُبلغ السائق والتاجر.', 'Done. The driver and seller were told.') });
    setChoice('');
    if (onDone) onDone();
    else router.refresh();
  }

  const label = (o: (typeof options)[number]) => {
    const parts = [o.d.name ?? ltrIsolate(formatLibyanPhone(o.d.phone))];
    if (o.km != null) parts.push(`${o.km.toFixed(1)} ${L('كم', 'km')}`);
    if (o.d.vehicle && !o.fits) parts.push(L(...VEHICLE_LABEL[o.d.vehicle]));
    if (o.d.orderId) parts.push(L('معه طلب', 'on an order'));
    else if (!o.d.online) parts.push(L('غير متصل', 'offline'));
    if (o.d.blocked) parts.push(L('موقوف: نقود', 'stopped: cash'));
    return parts.join(' · ');
  };

  return (
    <div className="assign">
      <label>
        {order.driverId ? L('انقل الطلب لسائق آخر', 'Move to another driver') : L('أعطِ الطلب لسائق', 'Give to a driver')}
        <select value={choice} onChange={(e) => setChoice(e.target.value)} disabled={busy || !drivers}>
          <option value="">{drivers ? L('اختر سائقًا…', 'Choose a driver…') : L('جارٍ التحميل…', 'Loading…')}</option>
          {options.map((o) => (
            <option key={o.d.id} value={o.d.id} disabled={!!o.d.orderId}>
              {label(o)}
            </option>
          ))}
        </select>
      </label>
      <div className="actions">
        <button type="button" disabled={!choice || busy} onClick={() => run(`/admin/orders/${order.id}/assign`, { driverId: choice })}>
          {L('أعطِه', 'Assign')}
        </button>
        {order.driverId && order.status === 'assigned' && (
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(`/admin/orders/${order.id}/unassign`)}>
            {L('اسحبه وابحث من جديد', 'Take off and search again')}
          </button>
        )}
      </div>
      {drivers && options.length === 0 && <p className="muted small">{L('لا يوجد سائقون متصلون الآن.', 'No drivers are online right now.')}</p>}
      {message && <p className={message.ok ? 'muted small' : 'error'} role="status">{message.text}</p>}
    </div>
  );
}
