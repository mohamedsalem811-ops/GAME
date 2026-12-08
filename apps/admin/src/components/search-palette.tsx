'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatLibyanPhone, Language, SearchResults } from '@wasly/shared';
import { api, makeL } from '@/lib/text';
import { STATUS } from '@/lib/orders';

type Hit = { href: string; kind: string; title: string; phone: string; note?: string };

/** Ctrl+K (or ⌘K) anywhere in the dashboard: find an order, seller or driver by code, phone or name. */
export function SearchPalette({ lang }: { lang: Language }) {
  const L = makeL(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0);
    else {
      setQ('');
      setHits(null);
    }
  }, [open]);

  useEffect(() => {
    const text = q.trim();
    if (!text) return setHits(null);
    const timer = setTimeout(async () => {
      const r = await api<SearchResults>(`/admin/search?q=${encodeURIComponent(text)}`);
      if (!r.ok) return setHits([]);
      setActive(0);
      setHits([
        ...r.data.orders.map((o) => ({ href: `/orders/${o.id}`, kind: L('طلب', 'Order'), title: `${o.code} · ${o.recipientName}`, phone: o.recipientPhone, note: L(STATUS[o.status].ar, STATUS[o.status].en) })),
        ...r.data.sellers.map((s) => ({ href: `/money/sellers/${s.id}`, kind: L('تاجر', 'Seller'), title: s.shopName ?? s.name ?? '—', phone: s.phone, note: s.name && s.shopName ? s.name : undefined })),
        ...r.data.drivers.map((d) => ({ href: `/drivers/${d.id}`, kind: L('سائق', 'Driver'), title: d.name ?? '—', phone: d.phone })),
      ]);
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  function go(h: Hit) {
    setOpen(false);
    router.push(h.href);
  }

  return (
    <>
      <button type="button" className="search-open" onClick={() => setOpen(true)}>
        {L('بحث', 'Search')} <kbd>Ctrl K</kbd>
      </button>
      {open && (
        <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="palette" role="dialog" aria-modal="true" aria-label={L('بحث سريع', 'Quick search')}>
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (!hits?.length) return;
                if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % hits.length); }
                if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + hits.length) % hits.length); }
                if (e.key === 'Enter') { e.preventDefault(); go(hits[active]); }
              }}
              placeholder={L('رقم الطلب أو رقم هاتف أو اسم', 'Order code, phone number or name')}
              aria-label={L('بحث', 'Search')}
            />
            {hits && (
              hits.length === 0 ? (
                <p className="muted" style={{ padding: '8px 4px', margin: 0 }}>{L('لا نتائج.', 'Nothing found.')}</p>
              ) : (
                <ul role="listbox">
                  {hits.map((h, n) => (
                    <li key={h.href} role="option" aria-selected={n === active}>
                      <button type="button" className={n === active ? 'is-active' : ''} onMouseEnter={() => setActive(n)} onClick={() => go(h)}>
                        <span className="kind">{h.kind}</span>
                        <span><b><bdi>{h.title}</bdi></b><br /><span className="muted small"><bdi dir="ltr">{formatLibyanPhone(h.phone)}</bdi>{h.note ? ` · ${h.note}` : ''}</span></span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            )}
          </div>
        </div>
      )}
    </>
  );
}
