import React from "react";

export interface Choice<T extends string> { id: T; label: string }

/** A radio group drawn as a segmented control. Arrow keys move between options; the selected one is the tab stop. */
export function Segmented<T extends string>({ label, choices, value, onChange, testId }: { label: string; choices: readonly Choice<T>[]; value: T; onChange: (v: T) => void; testId?: string }) {
  const move = (dir: number) => {
    const i = choices.findIndex((c) => c.id === value);
    onChange(choices[(i + dir + choices.length) % choices.length].id);
  };
  return (
    <div className="cb-seg" role="radiogroup" aria-label={label} data-testid={testId}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(1); }
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      }}>
      {choices.map((c) => (
        <button key={c.id} type="button" role="radio" aria-checked={c.id === value} tabIndex={c.id === value ? 0 : -1}
          className={c.id === value ? "is-on" : undefined} onClick={() => onChange(c.id)} data-testid={testId ? `${testId}-${c.id}` : undefined}>
          {c.label}
        </button>
      ))}
    </div>
  );
}

export const Switch = ({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }) => (
  <label className="cb-switch">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
    <span>{label}</span>
  </label>
);
