'use client';

import { useEffect, useRef, useState } from 'react';
import type { Invite, Rsvp } from '@/types';
import type { TemplateTheme } from '@/lib/template-theme';

interface GuestSlot {
  person_name: string;
  attending: boolean | null;
  meal_preference: string;
  dietary_notes: string;
}

interface Props {
  invite: Invite;
  existingRsvps: Rsvp[];
  slug: string;
  mealOptions?: string[];
  theme?: Partial<TemplateTheme>;
}

type Step = 1 | 2 | 3;

const STEP_TITLES: Record<Step, string> = {
  1: 'Who is coming?',
  2: 'Attendance and meals',
  3: 'Check your reply',
};

const emptySlot = (name = ''): GuestSlot => ({
  person_name: name,
  attending: null,
  meal_preference: '',
  dietary_notes: '',
});

function makeSlots(invite: Invite, existing: Rsvp[]): GuestSlot[] {
  if (existing.length > 0) {
    return existing.map((ex) => ({
      person_name: ex.person_name,
      attending: ex.attending,
      meal_preference: ex.meal_preference ?? '',
      dietary_notes: ex.dietary_notes ?? '',
    }));
  }
  return [emptySlot(invite.guest_name)];
}

const FALLBACK = {
  pageBg: '#FFFFFF',
  displayFont: '"Cormorant Garamond", Georgia, serif',
  bodyFont: '"Montserrat", system-ui, sans-serif',
  ink: '#1A1A1A',
  primaryMuted: 'rgba(26,26,26,0.18)',
  primaryContrast: '#FFFFFF',
};

export function RsvpForm({ invite, existingRsvps, slug, mealOptions = [], theme: themeProp }: Props) {
  const t = { ...FALLBACK, ...themeProp };
  const hasMeals = mealOptions.length > 0;

  const [slots, setSlots] = useState<GuestSlot[]>(() => makeSlots(invite, existingRsvps));
  const [step, setStep] = useState<Step>(existingRsvps.length > 0 ? 3 : 1);
  const [sameMeal, setSameMeal] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusName = useRef<number | null>(null);
  const pending = useRef(false);

  useEffect(() => {
    if (!pending.current) return;
    pending.current = false;
    const target = focusName.current;
    focusName.current = null;
    if (target !== null) document.getElementById(`rsvp-name-${target}`)?.focus();
    else headingRef.current?.focus();
  }, [step, slots.length]);

  function goTo(next: Step, nameIndex: number | null = null) {
    pending.current = true;
    focusName.current = nameIndex;
    setStep(next);
  }

  function updateSlot(i: number, patch: Partial<GuestSlot>) {
    setSlots((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }

  function setMeal(i: number, meal: string) {
    setSlots((prev) =>
      prev.map((s, idx) =>
        idx === i || (sameMeal && s.attending !== false) ? { ...s, meal_preference: meal } : s
      )
    );
  }

  function toggleSameMeal(on: boolean) {
    setSameMeal(on);
    if (!on) return;
    const meal = slots.find((s) => s.attending !== false && s.meal_preference)?.meal_preference;
    if (meal) {
      setSlots((prev) => prev.map((s) => (s.attending !== false ? { ...s, meal_preference: meal } : s)));
    }
  }

  const nameOf = (s: GuestSlot, i: number) => s.person_name.trim() || `Guest ${i + 1}`;

  const blankIndex = slots.findIndex((s) => !s.person_name.trim());
  const namesError = blankIndex >= 0 ? `Add a name for guest ${blankIndex + 1}, or remove that guest.` : '';

  const detailsProblem = slots
    .map((s, i) => {
      if (s.attending === null) return `Choose whether ${nameOf(s, i)} is coming.`;
      if (s.attending && hasMeals && !s.meal_preference) return `${nameOf(s, i)} still needs a meal.`;
      return '';
    })
    .find(Boolean) ?? '';

  async function submit() {
    if (namesError || detailsProblem) return;
    setStatus('loading');
    setErrorMsg('');
    try {
      const res = await fetch('/api/rsvp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guests: slots.map((s) => ({
            person_name: s.person_name.trim(),
            attending: s.attending,
            meal_preference: s.attending ? s.meal_preference || undefined : undefined,
            dietary_notes: s.attending && s.dietary_notes ? s.dietary_notes : undefined,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Submission failed');
      setStatus('success');
      window.location.href = `/invite/${slug}`;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Something went wrong');
      setStatus('error');
    }
  }

  const text: React.CSSProperties = { fontFamily: t.bodyFont, color: t.ink, margin: 0 };

  const pill = (selected: boolean): React.CSSProperties => ({
    minHeight: 44,
    padding: '10px 18px',
    borderRadius: 32,
    border: `1px solid ${t.ink}`,
    background: selected ? t.ink : 'transparent',
    color: selected ? t.pageBg : t.ink,
    fontFamily: t.bodyFont,
    fontSize: 15,
    cursor: 'pointer',
  });

  const cta = (enabled: boolean): React.CSSProperties => ({
    flex: 1,
    minHeight: 48,
    padding: '14px 24px',
    borderRadius: 32,
    border: 'none',
    background: enabled ? t.ink : t.primaryMuted,
    color: enabled ? t.primaryContrast : t.ink,
    fontFamily: t.bodyFont,
    fontSize: 14,
    fontWeight: 600,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    cursor: enabled ? 'pointer' : 'not-allowed',
  });

  const backButton: React.CSSProperties = { ...cta(true), background: 'transparent', color: t.ink, border: `1px solid ${t.ink}` };

  const fieldStyle: React.CSSProperties = {
    width: '100%',
    border: 'none',
    borderBottom: `1px solid ${t.ink}`,
    background: 'transparent',
    fontFamily: t.bodyFont,
    fontSize: 17,
    color: t.ink,
    padding: '10px 0',
    boxSizing: 'border-box',
  };

  if (status === 'success') {
    return (
      <div role="status" aria-live="polite" style={{ textAlign: 'center', padding: '36px 0' }}>
        <p style={{ ...text, fontFamily: t.displayFont, fontSize: 22, fontWeight: 500 }}>Response saved</p>
      </div>
    );
  }

  // Step 3 can open directly for a returning guest whose saved reply is
  // incomplete (e.g. attending with no meal), so it explains both problems.
  const problem = step === 1 ? namesError : step === 2 ? detailsProblem : namesError || detailsProblem;
  const blocked = Boolean(problem) || (step === 3 && status === 'loading');

  function next() {
    if (blocked) return;
    if (step === 1) goTo(2);
    else if (step === 2) goTo(3);
    else void submit();
  }

  return (
    <form
      className="rsvp-form"
      aria-labelledby="rsvp-step-heading"
      onSubmit={(e) => { e.preventDefault(); next(); }}
      style={{ ['--rsvp-ink' as string]: t.ink, display: 'flex', flexDirection: 'column', gap: 24, width: '100%' } as React.CSSProperties}
    >
      <div>
        <div aria-hidden="true" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          {[1, 2, 3].map((n) => (
            <span
              key={n}
              style={{ width: 10, height: 10, borderRadius: '50%', border: `1px solid ${t.ink}`, background: n <= step ? t.ink : 'transparent' }}
            />
          ))}
        </div>
        <h2 id="rsvp-step-heading" ref={headingRef} tabIndex={-1} style={{ margin: 0 }}>
          <span style={{ ...text, display: 'block', fontSize: 14, marginBottom: 6 }}>Step {step} of 3</span>
          <span style={{ ...text, display: 'block', fontFamily: t.displayFont, fontSize: 'clamp(26px, 5vw, 34px)', fontWeight: 500 }}>
            {STEP_TITLES[step]}
          </span>
        </h2>
      </div>

      {step === 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {slots.map((slot, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
              <div style={{ flex: 1 }}>
                <label htmlFor={`rsvp-name-${i}`} style={{ ...text, fontSize: 14 }}>
                  {i === 0 ? 'Your full name' : `Guest ${i + 1} full name`}
                </label>
                <input
                  id={`rsvp-name-${i}`}
                  type="text"
                  autoComplete={i === 0 ? 'name' : 'off'}
                  value={slot.person_name}
                  onChange={(e) => updateSlot(i, { person_name: e.target.value })}
                  style={fieldStyle}
                />
              </div>
              {i > 0 && (
                <button
                  type="button"
                  onClick={() => setSlots((prev) => prev.filter((_, idx) => idx !== i))}
                  aria-label={`Remove ${nameOf(slot, i)}`}
                  style={{ ...pill(false), minWidth: 44, padding: 0, fontSize: 20 }}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {slots.length < invite.max_guests && (
            <button
              type="button"
              onClick={() => { focusName.current = slots.length; pending.current = true; setSlots((prev) => [...prev, emptySlot()]); }}
              style={{ ...pill(false), borderStyle: 'dashed' }}
            >
              + Add another guest
            </button>
          )}
        </div>
      )}

      {step === 2 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {slots.map((slot, i) => {
            const name = nameOf(slot, i);
            return (
              <fieldset key={i} style={{ border: `1px solid ${t.ink}`, borderRadius: 12, padding: 16, margin: 0 }}>
                <legend style={{ ...text, fontFamily: t.displayFont, fontSize: 22, fontWeight: 500, padding: '0 6px' }}>{name}</legend>
                <div role="radiogroup" aria-label={`Attendance for ${name}`} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                  {[
                    { value: true, label: 'Joyfully accepts' },
                    { value: false, label: 'Regretfully declines' },
                  ].map(({ value, label }) => (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={slot.attending === value}
                      onClick={() => updateSlot(i, { attending: value })}
                      style={pill(slot.attending === value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {slot.attending !== false && hasMeals && (
                  <div role="radiogroup" aria-label={`Meal for ${name}`} style={{ marginBottom: 14 }}>
                    <p style={{ ...text, fontSize: 14, marginBottom: 8 }}>Meal</p>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {mealOptions.map((opt) => {
                        const value = opt.toLowerCase();
                        const selected = slot.meal_preference.toLowerCase() === value;
                        return (
                          <button key={value} type="button" role="radio" aria-checked={selected} onClick={() => setMeal(i, value)} style={pill(selected)}>
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {slot.attending !== false && (
                  <div>
                    <label htmlFor={`rsvp-diet-${i}`} style={{ ...text, fontSize: 14 }}>
                      Allergies or dietary needs for {name}
                    </label>
                    <input
                      id={`rsvp-diet-${i}`}
                      type="text"
                      placeholder="e.g. no nuts, gluten free"
                      value={slot.dietary_notes}
                      onChange={(e) => updateSlot(i, { dietary_notes: e.target.value })}
                      style={fieldStyle}
                    />
                  </div>
                )}
              </fieldset>
            );
          })}
          {slots.length > 1 && hasMeals && (
            <label style={{ ...text, fontSize: 15, display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}>
              <input type="checkbox" checked={sameMeal} onChange={(e) => toggleSameMeal(e.target.checked)} style={{ width: 20, height: 20 }} />
              Use the same meal for everyone
            </label>
          )}
        </div>
      )}

      {step === 3 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {slots.map((slot, i) => (
            <li key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, borderBottom: `1px solid ${t.ink}`, paddingBottom: 12 }}>
              <div style={{ flex: 1 }}>
                <p style={{ ...text, fontFamily: t.displayFont, fontSize: 20, fontWeight: 500 }}>{nameOf(slot, i)}</p>
                <p style={{ ...text, fontSize: 15 }}>
                  {slot.attending === null
                    ? 'No answer yet'
                    : slot.attending
                      ? ['Attending', slot.meal_preference && mealOptions.find((m) => m.toLowerCase() === slot.meal_preference.toLowerCase()), slot.dietary_notes && `Notes: ${slot.dietary_notes}`].filter(Boolean).join(' · ')
                      : 'Not attending'}
                </p>
              </div>
              <button type="button" onClick={() => goTo(1, i)} aria-label={`Edit ${nameOf(slot, i)}`} style={{ ...pill(false), minWidth: 44 }}>
                Edit
              </button>
            </li>
          ))}
        </ul>
      )}

      {problem && (
        <p id="rsvp-problem" style={{ ...text, fontSize: 15 }}>{problem}</p>
      )}
      {status === 'error' && (
        <p role="alert" style={{ ...text, fontSize: 15, fontWeight: 600 }}>{errorMsg}</p>
      )}

      <div style={{ display: 'flex', gap: 12 }}>
        {step > 1 && (
          <button type="button" onClick={() => goTo((step - 1) as Step)} style={backButton}>Back</button>
        )}
        <button type="submit" disabled={blocked} aria-describedby={problem ? 'rsvp-problem' : undefined} style={cta(!blocked)}>
          {step < 3 ? 'Continue' : status === 'loading' ? 'Sending...' : 'Send response'}
        </button>
      </div>
    </form>
  );
}
