import {
  Activity,
  BarChart3,
  CircleDot,
  Disc3,
  Hexagon,
  Orbit,
  Sparkles,
  Sun,
  Waves,
  AudioLines,
  Check,
  CloudRain,
  Flame,
  Flower2,
  Snowflake,
  Star,
  SunMedium,
  WandSparkles,
} from 'lucide-react';
import type {
  ColorScheme,
  ParticleType,
  VisualizerMode,
  VisualizerSettings,
} from '../../types/studio';
import { PARTICLE_OPTIONS } from '../../utils/presets';
import {
  ColorSwatchInput,
  SectionTitle,
  SegmentedControl,
  SliderRow,
  ToggleRow,
} from '../StudioPrimitives';

const PARTICLE_ICONS: Record<ParticleType, typeof Sparkles> = {
  embers: Flame,
  dust: Sparkles,
  stars: Star,
  snow: Snowflake,
  bokeh: SunMedium,
  rain: CloudRain,
  fireflies: WandSparkles,
  petals: Flower2,
};

interface VisualTabProps {
  settings: VisualizerSettings;
  onChange: (patch: Partial<VisualizerSettings>) => void;
}

const MODES: Array<{ id: VisualizerMode; label: string; desc: string; icon: typeof CircleDot }> = [
  { id: 'radial', label: 'Radial Spectrum', desc: 'Cincin melingkar ala Trap Nation', icon: CircleDot },
  { id: 'bars', label: 'Linear Bars', desc: 'Batang spektrum dengan opsi cermin', icon: BarChart3 },
  { id: 'dualwave', label: 'Dual Soundwave', desc: 'Gelombang osiloskop halus', icon: Activity },
  { id: 'particles', label: 'Particle Burst', desc: 'Partikel bara & debu cahaya', icon: Sparkles },
  { id: 'vinyl', label: 'Glowing Vinyl', desc: 'Piringan hitam berputar & ring', icon: Disc3 },
  { id: 'orbit', label: 'Orbit Rings', desc: 'Cincin konsentris & satelit berputar', icon: Orbit },
  { id: 'horizon', label: 'Aurora Horizon', desc: 'Pita gelombang cahaya berlapis', icon: Waves },
  { id: 'starburst', label: 'Starburst Rays', desc: 'Sinar cahaya radial simetris tajam', icon: Sun },
  { id: 'tunnel', label: 'Bass Tunnel', desc: 'Lorong heksagon perspektif dinamis', icon: Hexagon },
  { id: 'wavebar', label: 'Hybrid Wave & Bars', desc: 'Gabungan batang bawah & gelombang atas', icon: AudioLines },
];

export function VisualTab({ settings, onChange }: VisualTabProps) {
  const showRadiusSlider =
    settings.mode === 'radial' ||
    settings.mode === 'orbit' ||
    settings.mode === 'starburst';

  const selectedParticles = settings.particleTypes ?? [];

  const toggleParticleType = (type: ParticleType) => {
    const exists = selectedParticles.includes(type);
    const next = exists
      ? selectedParticles.filter((item) => item !== type)
      : [...selectedParticles, type];
    onChange({
      particleTypes: next,
      ambientDust: next.length > 0 ? true : settings.ambientDust,
    });
  };

  return (
    <div className="space-y-6">
      <section className="space-y-2.5">
        <SectionTitle>Mode Visualizer ({MODES.length})</SectionTitle>
        <div className="space-y-1.5">
          {MODES.map((m) => {
            const Icon = m.icon;
            const active = settings.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ mode: m.id })}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] ${
                  active
                    ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)] ring-1 ring-[var(--ui-accent-ring)]'
                    : 'border border-[var(--ui-border)] bg-[var(--ui-surface)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-[var(--ui-accent)]' : 'text-[var(--ui-text-muted)]'}`}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-medium">{m.label}</span>
                  <span className="block truncate text-[11px] text-[var(--ui-text-muted)]">{m.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-3 border-t border-[var(--ui-border)] pt-5">
        <SectionTitle>Skema Warna Spektrum</SectionTitle>
        <SegmentedControl<ColorScheme>
          ariaLabel="Skema warna spektrum"
          value={settings.colorScheme}
          onChange={(colorScheme) => onChange({ colorScheme })}
          options={[
            { value: 'solid', label: 'Solid' },
            { value: 'gradient2', label: '2 Warna' },
            { value: 'gradient3', label: '3 Warna' },
            { value: 'rainbow', label: 'Rainbow' },
          ]}
        />
        {settings.colorScheme !== 'rainbow' ? (
          <div className="space-y-2 pt-1">
            <ColorSwatchInput
              label="Warna Utama"
              value={settings.color1}
              onChange={(color1) => onChange({ color1 })}
            />
            {settings.colorScheme === 'gradient2' || settings.colorScheme === 'gradient3' ? (
              <ColorSwatchInput
                label="Warna Tengah / Kedua"
                value={settings.color2}
                onChange={(color2) => onChange({ color2 })}
              />
            ) : null}
            {settings.colorScheme === 'gradient3' ? (
              <ColorSwatchInput
                label="Warna Akhir"
                value={settings.color3}
                onChange={(color3) => onChange({ color3 })}
              />
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="space-y-4 border-t border-[var(--ui-border)] pt-5">
        <SectionTitle>Geometri & Glow</SectionTitle>
        <SliderRow
          label="Jumlah Batang / Segmen"
          value={settings.barCount}
          min={24}
          max={120}
          step={2}
          displayValue={`${settings.barCount}`}
          onChange={(barCount) => onChange({ barCount })}
        />
        <SliderRow
          label="Ketebalan Garis"
          value={settings.lineThickness}
          min={1}
          max={8}
          step={0.1}
          displayValue={`${settings.lineThickness.toFixed(1)} px`}
          onChange={(lineThickness) => onChange({ lineThickness })}
        />
        {showRadiusSlider ? (
          <SliderRow
            label="Radius Lingkaran"
            value={settings.radialRadius}
            min={0.14}
            max={0.34}
            step={0.01}
            displayValue={`${Math.round(settings.radialRadius * 100)}%`}
            onChange={(radialRadius) => onChange({ radialRadius })}
          />
        ) : null}
        {settings.mode === 'bars' ? (
          <div className="space-y-3">
            <SegmentedControl<'horizontal' | 'vertical'>
              ariaLabel="Orientasi batang spektrum"
              value={settings.barOrientation}
              onChange={(barOrientation) => onChange({ barOrientation })}
              options={[
                { value: 'horizontal', label: 'Horizontal' },
                { value: 'vertical', label: 'Vertikal' },
              ]}
            />
            <ToggleRow
              label="Efek Cermin (Mirror)"
              checked={settings.mirrorBars}
              onChange={(mirrorBars) => onChange({ mirrorBars })}
            />
          </div>
        ) : null}
        <SliderRow
          label="Intensitas Outer Glow"
          value={settings.glowIntensity}
          min={0}
          max={1}
          step={0.01}
          displayValue={`${Math.round(settings.glowIntensity * 100)}%`}
          onChange={(glowIntensity) => onChange({ glowIntensity })}
        />
      </section>

      <section className="space-y-3 border-t border-[var(--ui-border)] pt-5">
        <div className="flex items-center justify-between gap-2">
          <SectionTitle>Partikel Cahaya ({PARTICLE_OPTIONS.length})</SectionTitle>
          <span className="text-[10px] font-medium text-[var(--ui-accent-text)]">
            {selectedParticles.length} dipilih
          </span>
        </div>
        <ToggleRow
          label="Aktifkan Lapisan Partikel"
          description="Pilih satu atau gabungkan beberapa jenis sekaligus"
          checked={settings.ambientDust}
          onChange={(ambientDust) => onChange({ ambientDust })}
        />

        <div
          role="group"
          aria-label="Jenis partikel cahaya"
          className="grid grid-cols-2 gap-1.5"
        >
          {PARTICLE_OPTIONS.map((opt) => {
            const Icon = PARTICLE_ICONS[opt.id];
            const active = selectedParticles.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleParticleType(opt.id)}
                title={opt.desc}
                className={`relative flex items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] ${
                  active
                    ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)] ring-1 ring-[var(--ui-accent-ring)]'
                    : 'border border-[var(--ui-border)] bg-[var(--ui-surface)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]'
                }`}
              >
                <Icon
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                    active ? 'text-[var(--ui-accent)]' : 'text-[var(--ui-text-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-1 text-[11px] font-medium">
                    <span className="truncate">{opt.label}</span>
                    {active ? (
                      <Check className="h-3 w-3 shrink-0 text-[var(--ui-accent)]" aria-hidden="true" />
                    ) : null}
                  </span>
                  <span className="block truncate text-[10px] text-[var(--ui-text-muted)]">
                    {opt.desc}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {settings.ambientDust || settings.mode === 'particles' ? (
          <SliderRow
            label="Kecepatan Partikel"
            value={settings.particleSpeed}
            min={0.2}
            max={2.4}
            step={0.05}
            displayValue={`${settings.particleSpeed.toFixed(2)}×`}
            onChange={(particleSpeed) => onChange({ particleSpeed })}
          />
        ) : null}
      </section>
    </div>
  );
}
