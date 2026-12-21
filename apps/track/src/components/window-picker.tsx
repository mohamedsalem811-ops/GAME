'use client';

import { useState } from 'react';
import { tripoliClock, windowLabel, windowName, type DeliveryWindow, type WindowChoice, type WindowChoices } from '@wasly/shared';

/** "When will you be home?": now, within the hour, after asr or maghrib, or a set hour. */
export function WindowPicker({ choices, value, onChange, disabled }: { choices: WindowChoices; value: WindowChoice; onChange: (w: WindowChoice) => void; disabled?: boolean }) {
  const [slotsOpen, setSlotsOpen] = useState(value.kind === 'slot');
  const pick = (w: WindowChoice) => {
    setSlotsOpen(w.kind === 'slot');
    onChange(w);
  };
  const on = (kind: string) => (value.kind === kind ? 'btn-primary' : 'btn-secondary');
  const sub = (w: DeliveryWindow) => (w.kind === 'soon' ? `${tripoliClock(w.start)}–${tripoliClock(w.end)}` : windowLabel(w).split(' · ')[1] ?? '');
  return (
    <div className="card" style={{ gap: 8 }}>
      <b>متى تكون موجود؟</b>
      <div className="place-chips">
        <button type="button" className={`btn ${on('now')}`} disabled={disabled} onClick={() => pick({ kind: 'now' })}>
          الآن
        </button>
        {choices.options.map((w) => (
          <button key={w.kind} type="button" className={`btn ${on(w.kind)}`} disabled={disabled} onClick={() => pick({ kind: w.kind })}>
            {w.day === 'tomorrow' ? 'بكرة ' : ''}
            {windowName(w.kind)}
            <span className="small muted"> · {sub(w)}</span>
          </button>
        ))}
        {choices.slots.length ? (
          <button type="button" className={`btn ${on('slot')}`} disabled={disabled} onClick={() => setSlotsOpen((v) => !v)}>
            وقت محدد
          </button>
        ) : null}
      </div>
      {slotsOpen ? (
        <div className="place-chips">
          {choices.slots.map((s) => (
            <button
              key={s.start}
              type="button"
              className={`btn ${value.kind === 'slot' && value.start === s.start ? 'btn-primary' : 'btn-secondary'}`}
              disabled={disabled}
              onClick={() => pick({ kind: 'slot', start: s.start })}
            >
              {windowLabel(s)}
            </button>
          ))}
        </div>
      ) : null}
      <span className="small muted">نجيبوا لك الطلب في الوقت اللي تختاره، والسائق ما يطلعش قبلها.</span>
    </div>
  );
}
