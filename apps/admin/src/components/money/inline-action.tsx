'use client';

import { useState } from 'react';
import { errorMessage, Language } from '@wasly/shared';
import { makeL } from '@/lib/text';

export interface ActionField {
  name: string;
  label: string;
  placeholder?: string;
  initial?: string;
  required?: boolean;
  ltr?: boolean;
  /** A choice instead of free text: [value, label]. */
  options?: [string, string][];
}

/**
 * A button that opens a small form in place: a reference, an amount, a reason.
 * `run` gets the typed values (and a `requestId` for this opening) and returns an error code, or null when done.
 */
export function InlineAction({
  lang,
  label,
  confirmLabel,
  fields,
  run,
  tone,
  disabled,
}: {
  lang: Language;
  label: string;
  confirmLabel: string;
  fields: ActionField[];
  run: (values: Record<string, string>) => Promise<string | null>;
  tone?: 'ghost' | 'danger';
  disabled?: boolean;
}) {
  const L = makeL(lang);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open)
    return (
      <button
        type="button"
        className={tone}
        disabled={disabled}
        onClick={() => {
          // A fresh id each time the form opens: sending it twice by mistake is made only once.
          setValues({ ...Object.fromEntries(fields.map((f) => [f.name, f.initial ?? ''])), requestId: crypto.randomUUID() });
          setError(null);
          setOpen(true);
        }}
      >
        {label}
      </button>
    );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const err = await run(values);
    setBusy(false);
    if (err) setError(err);
    else setOpen(false);
  }

  return (
    <form className="inline-action" onSubmit={submit}>
      {fields.map((f) => (
        <label key={f.name}>
          <span>{f.label}</span>
          {f.options ? (
            <select value={values[f.name] ?? ''} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
              {f.options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          ) : (
          <input
            dir={f.ltr ? 'ltr' : undefined}
            value={values[f.name] ?? ''}
            placeholder={f.placeholder}
            required={f.required}
            autoFocus={f === fields[0]}
            onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
          />
          )}
        </label>
      ))}
      <button type="submit" disabled={busy}>{confirmLabel}</button>
      <button type="button" className="ghost" onClick={() => setOpen(false)}>{L('إلغاء', 'Cancel')}</button>
      {error && <p className="error" role="alert">{error === 'bad_amount' ? L('اكتب مبلغًا صحيحًا.', 'Type a valid amount.') : errorMessage(lang, error)}</p>}
    </form>
  );
}
