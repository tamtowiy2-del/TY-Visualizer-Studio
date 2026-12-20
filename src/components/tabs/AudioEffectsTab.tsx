import type { FftSize, VisualizerSettings } from '../../types/studio';
import { SectionTitle, SliderRow, ToggleRow } from '../StudioPrimitives';

interface AudioEffectsTabProps {
  settings: VisualizerSettings;
  onChange: (patch: Partial<VisualizerSettings>) => void;
}

const FFT_OPTIONS: FftSize[] = [64, 128, 256, 512, 1024, 2048];

export function AudioEffectsTab({ settings, onChange }: AudioEffectsTabProps) {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <SectionTitle>Analyser (Web Audio API)</SectionTitle>
        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--ui-text-muted)]">FFT Size (Resolusi Frekuensi)</span>
          <div className="grid grid-cols-3 gap-1.5">
            {FFT_OPTIONS.map((fft) => {
              const active = settings.fftSize === fft;
              return (
                <button
                  key={fft}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ fftSize: fft })}
                  className={`rounded-md py-1.5 font-mono text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)] ring-1 ring-[var(--ui-accent-ring)]'
                      : 'border border-[var(--ui-border)] bg-[var(--ui-surface)] text-[var(--ui-text-muted)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]'
                  }`}
                >
                  {fft}
                </button>
              );
            })}
          </div>
        </div>

        <SliderRow
          label="Smoothing Time Constant"
          value={settings.smoothing}
          min={0.1}
          max={0.95}
          step={0.01}
          displayValue={settings.smoothing.toFixed(2)}
          onChange={(smoothing) => onChange({ smoothing })}
        />
      </section>

      <section className="space-y-4 border-t border-[var(--ui-border)] pt-5">
        <SectionTitle>Sensitivitas Frekuensi</SectionTitle>
        <SliderRow
          label="Sensitivitas Bass"
          value={settings.bassSensitivity}
          min={0.5}
          max={2.2}
          step={0.05}
          displayValue={`${settings.bassSensitivity.toFixed(2)}×`}
          onChange={(bassSensitivity) => onChange({ bassSensitivity })}
        />
        <SliderRow
          label="Sensitivitas Treble"
          value={settings.trebleSensitivity}
          min={0.5}
          max={2.2}
          step={0.05}
          displayValue={`${settings.trebleSensitivity.toFixed(2)}×`}
          onChange={(trebleSensitivity) => onChange({ trebleSensitivity })}
        />
      </section>

      <section className="space-y-3 border-t border-[var(--ui-border)] pt-5">
        <SectionTitle>Bass React / Pulse</SectionTitle>
        <ToggleRow
          label="Aktifkan Denyut Bass"
          description="Elemen visual berdenyut halus mengikuti frekuensi rendah"
          checked={settings.bassPulseEnabled}
          onChange={(bassPulseEnabled) => onChange({ bassPulseEnabled })}
        />
        {settings.bassPulseEnabled ? (
          <div className="space-y-3 pt-1">
            <SliderRow
              label="Kekuatan Zoom Pulse"
              value={settings.bassPulseStrength}
              min={0.01}
              max={0.1}
              step={0.005}
              displayValue={`1.00–${(1 + settings.bassPulseStrength).toFixed(3)}×`}
              onChange={(bassPulseStrength) => onChange({ bassPulseStrength })}
            />
            <ToggleRow
              label="Denyut Background"
              checked={settings.pulseTargetBg}
              onChange={(pulseTargetBg) => onChange({ pulseTargetBg })}
            />
            <ToggleRow
              label="Denyut Logo / Emblem"
              checked={settings.pulseTargetLogo}
              onChange={(pulseTargetLogo) => onChange({ pulseTargetLogo })}
            />
            <ToggleRow
              label="Cahaya Tepi Kanvas"
              checked={settings.pulseTargetBorder}
              onChange={(pulseTargetBorder) => onChange({ pulseTargetBorder })}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}
