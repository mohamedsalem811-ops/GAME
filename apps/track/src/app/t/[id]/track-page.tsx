'use client';

import { useEffect, useState } from 'react';
import { GrowthFooter, RoadLine, ShopHeader } from '@/components/brand';
import { SAMPLE } from '@/lib/sample';

const STAGES = [
  { title: 'تم استلام طلبك من المتجر', progress: 0.35, minutes: 18 },
  { title: 'طلبك في الطريق إليك', progress: 0.6, minutes: 12 },
  { title: `${SAMPLE.driver} قريب منك`, progress: 0.88, minutes: 3 },
  { title: 'وصل طلبك', progress: 1, minutes: 0 },
];

/** What the customer sees: where the order is, when it arrives, how much cash to prepare. */
export function TrackPage({ id }: { id: string }) {
  const [i, setI] = useState(1);
  const [stars, setStars] = useState(0);
  // Prototype: the order moves on every few seconds.
  useEffect(() => {
    if (i >= STAGES.length - 1) return;
    const t = setTimeout(() => setI(i + 1), 6000);
    return () => clearTimeout(t);
  }, [i]);
  const s = STAGES[i];
  const done = i === STAGES.length - 1;

  return (
    <main>
      <ShopHeader shop={SAMPLE.shop} initial={SAMPLE.initial} />
      <section className="hero" aria-live="polite">
        <span className="small muted">
          طلب <bdi dir="ltr">{id}</bdi>
        </span>
        <h1>{s.title}</h1>
        <RoadLine progress={s.progress} stops={['المتجر', 'في الطريق', 'عندك']} />
        {!done && <p className="muted">يصل خلال {s.minutes} دقيقة تقريبًا</p>}
      </section>

      {!done ? (
        <>
          <section className="card">
            <span className="small muted">جهّز المبلغ نقدًا</span>
            <span className="money">{SAMPLE.amount} د.ل</span>
            <span className="small muted">يشمل ثمن الطلب والتوصيل. السائق يحمل فكة.</span>
          </section>
          <section className="card">
            <div className="row between">
              <div className="row">
                <div className="avatar" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }} aria-hidden="true">
                  {SAMPLE.driver.slice(0, 1)}
                </div>
                <div>
                  <strong>{SAMPLE.driver}</strong>
                  <div className="small muted">
                    {SAMPLE.vehicle} · <bdi dir="ltr">{SAMPLE.plate}</bdi> · ★ {SAMPLE.rating}
                  </div>
                </div>
              </div>
            </div>
            <div className="row">
              <a className="btn btn-primary" href="tel:+218911111111">اتصل بالسائق</a>
              <a className="btn btn-secondary" href="#">راسله</a>
            </div>
          </section>
        </>
      ) : (
        <section className="card" style={{ alignItems: 'center', textAlign: 'center' }}>
          <span className="badge badge-done">✓ تم التسليم</span>
          <h2 style={{ fontSize: 20 }}>كيف كانت تجربتك؟</h2>
          <div className="row" role="radiogroup" aria-label="التقييم">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                role="radio"
                aria-checked={stars === n}
                aria-label={`${n} من 5`}
                onClick={() => setStars(n)}
                style={{ background: 'none', border: 0, fontSize: 34, cursor: 'pointer', color: n <= stars ? 'var(--accent)' : 'var(--border)', minWidth: 44, minHeight: 44 }}
              >
                ★
              </button>
            ))}
          </div>
          {stars > 0 && <p className="small muted">شكرًا! يصل تقييمك إلى {SAMPLE.shop} وإلى وصّلي.</p>}
        </section>
      )}
      <GrowthFooter />
    </main>
  );
}
