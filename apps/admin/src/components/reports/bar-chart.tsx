'use client';

import { useState } from 'react';

export interface Bar {
  key: string;
  /** Under the bar (may be blank to thin out labels). */
  tick: string;
  /** In the tooltip and the table. */
  label: string;
  value: number;
  /** The value as text, e.g. "12" or "340 LYD". */
  display: string;
}

/**
 * One series of bars with a value on hover or keyboard focus, and the same
 * numbers in a table underneath. Time runs left to right in both languages.
 */
export function BarChart({ bars, title, tableLabel, valueLabel, height = 180 }: { bars: Bar[]; title: string; tableLabel: string; valueLabel: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 520;
  const top = 12;
  const bottom = 26;
  const left = 40;
  const plotH = height - top - bottom;
  const max = Math.max(1, ...bars.map((b) => b.value));
  const nice = niceMax(max);
  const step = (W - left) / Math.max(1, bars.length);
  const gap = Math.min(2, step * 0.2);
  const barW = Math.max(1, step - gap);
  const y = (v: number) => top + plotH - (Math.max(0, v) / nice) * plotH;
  const grid = [0, nice / 2, nice];
  const h = hover !== null ? bars[hover] : null;

  return (
    <figure className="chart" aria-label={title}>
      <div className="chart-wrap" dir="ltr">
        <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={title} onPointerLeave={() => setHover(null)}>
          {grid.map((g) => (
            <g key={g}>
              <line x1={left} x2={W} y1={y(g)} y2={y(g)} className="chart-grid" />
              <text x={left - 6} y={y(g) + 4} textAnchor="end" className="chart-axis">
                {formatTick(g)}
              </text>
            </g>
          ))}
          {bars.map((b, i) => {
            const x = left + i * step + gap / 2;
            const yy = y(b.value);
            const bh = top + plotH - yy;
            return (
              <g
                key={b.key}
                tabIndex={0}
                role="graphics-symbol"
                aria-label={`${b.label}: ${b.display}`}
                onPointerEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className={hover === i ? 'chart-bar on' : 'chart-bar'}
              >
                {/* The hit area is the whole column, not only the painted bar. */}
                <rect x={left + i * step} y={top} width={step} height={plotH} fill="transparent" />
                {b.value > 0 && <path d={roundedTop(x, yy, barW, bh, Math.min(4, barW / 2, bh))} />}
                {b.tick && (
                  <text x={x + barW / 2} y={height - 6} textAnchor="middle" className="chart-axis">
                    {b.tick}
                  </text>
                )}
              </g>
            );
          })}
          <line x1={left} x2={W} y1={top + plotH} y2={top + plotH} className="chart-base" />
        </svg>
        {h && hover !== null && (
          <div className="chart-tip" style={tipPlace((left + hover * step + step / 2) / W)} role="status">
            <b>{h.display}</b>
            <span>{h.label}</span>
          </div>
        )}
      </div>
      <details className="chart-table">
        <summary>{tableLabel}</summary>
        <table className="sim-table">
          <thead>
            <tr>
              <th />
              <th className="num">{valueLabel}</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.key}>
                <td>{b.label}</td>
                <td className="num">{b.display}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** Centred over the bar, but kept inside the chart near either edge. */
function tipPlace(at: number): React.CSSProperties {
  const shift = at < 0.2 ? '-10%' : at > 0.8 ? '-90%' : '-50%';
  return { left: `${at * 100}%`, transform: `translate(${shift}, -100%)` };
}

function niceMax(v: number) {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function formatTick(v: number) {
  return v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v * 10) / 10);
}

/** A bar anchored to the baseline with only its data end rounded. */
function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  const b = y + h;
  return `M${x},${b} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${b} Z`;
}
