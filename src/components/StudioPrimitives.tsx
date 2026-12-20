import type { ReactNode } from 'react';

interface SectionTitleProps {
  children: ReactNode;
}

export function SectionTitle({ children }: SectionTitleProps) {
  return (
    <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ui-text-muted)]">
      {children}
    </h3>
  );
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  displayValue?: string;
  onChange: (value: number) => void;
  id?: string;
}

export function SliderRow({
  label,
  value,
  min,
  max,
  step = 0.01,
  displayValue,
  onChange,
  id,
}: SliderRowProps) {
  const inputId = id || `slider-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <label htmlFor={inputId} className="text-[var(--ui-text-secondary)]">
          {label}
        </label>
        <span className="font-mono text-[11px] text-[var(--ui-accent-text)] tabular-nums">
          {displayValue ?? value.toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}
        </span>
      </div>
      <input
        id={inputId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="studio-slider"
      />
    </div>
  );
}

interface ToggleRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function ToggleRow({ label, description, checked, onChange }: ToggleRowProps) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1">
      <span className="min-w-0">
        <span className="block text-xs font-medium text-[var(--ui-text)]">{label}</span>
        {description ? (
          <span className="block text-[11px] text-[var(--ui-text-muted)]">{description}</span>
        ) : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] ${
          checked ? 'bg-[var(--ui-accent)]' : 'bg-[var(--ui-toggle-off)]'
        }`}
      >
        <span
          className={`block h-3.5 w-3.5 translate-y-[0.5px] rounded-full bg-white shadow transition-transform duration-150 ${
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
          }`}
        />
      </button>
    </label>
  );
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex items-center gap-1 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] p-1"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] ${
              active
                ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)] shadow-sm ring-1 ring-[var(--ui-accent-ring)]'
                : 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'
            }`}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface ColorSwatchInputProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}

export function ColorSwatchInput({ label, value, onChange }: ColorSwatchInputProps) {
  return (
    <label className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-2.5 py-2">
      <span className="truncate text-[11px] text-[var(--ui-text-secondary)]">{label}</span>
      <span className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-[10px] uppercase text-[var(--ui-text-muted)]">{value}</span>
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
        />
      </span>
    </label>
  );
}
