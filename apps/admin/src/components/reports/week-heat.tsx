/** Orders by weekday and hour: one colour, darker for more, with the number in each cell. */
export function WeekHeat({ week, days, caption }: { week: number[][]; days: string[]; caption: string }) {
  const max = Math.max(1, ...week.flat());
  return (
    <div className="table-scroll">
      <table className="week-heat">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <td />
            {Array.from({ length: 24 }, (_, h) => (
              <th key={h} scope="col">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {week.map((row, d) => (
            <tr key={d}>
              <th scope="row">{days[d]}</th>
              {row.map((n, h) => (
                <td
                  key={h}
                  title={`${days[d]} ${String(h).padStart(2, '0')}:00 · ${n}`}
                  style={n ? { background: `color-mix(in srgb, var(--brand) ${Math.round(12 + (n / max) * 88)}%, transparent)`, color: n / max > 0.5 ? 'var(--surface, #fff)' : undefined } : undefined}
                >
                  {n || ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
