import { useRef } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import type {
  FontChoice,
  LogoPosition,
  LogoShape,
  TextPosition,
  VisualizerSettings,
} from '../../types/studio';
import { APP_NAME, FONT_OPTIONS } from '../../utils/presets';
import {
  ColorSwatchInput,
  SectionTitle,
  SegmentedControl,
  SliderRow,
  ToggleRow,
} from '../StudioPrimitives';

interface TextLogoTabProps {
  settings: VisualizerSettings;
  logoName: string | null;
  onChange: (patch: Partial<VisualizerSettings>) => void;
  onUploadLogo: (file: File) => void;
  onClearLogo: () => void;
}

export function TextLogoTab({
  settings,
  logoName,
  onChange,
  onUploadLogo,
  onClearLogo,
}: TextLogoTabProps) {
  const logoInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <SectionTitle>Metadata Lagu</SectionTitle>
        <div className="space-y-2.5">
          <div className="space-y-1">
            <label htmlFor="song-title-input" className="text-[11px] text-[var(--ui-text-muted)]">
              Judul Lagu
            </label>
            <input
              id="song-title-input"
              type="text"
              value={settings.songTitle}
              onChange={(e) => onChange({ songTitle: e.target.value })}
              placeholder="Contoh: Kepergianmu"
              className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-input)] px-3 py-2 text-xs text-[var(--ui-text)] placeholder:text-[var(--ui-text-muted)]/60 focus:outline-none focus:ring-2 focus:ring-[var(--ui-accent-ring)]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="artist-name-input" className="text-[11px] text-[var(--ui-text-muted)]">
              Nama Artis / Penyanyi
            </label>
            <input
              id="artist-name-input"
              type="text"
              value={settings.artistName}
              onChange={(e) => onChange({ artistName: e.target.value })}
              placeholder="Contoh: TY"
              className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-input)] px-3 py-2 text-xs text-[var(--ui-text)] placeholder:text-[var(--ui-text-muted)]/60 focus:outline-none focus:ring-2 focus:ring-[var(--ui-accent-ring)]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="watermark-input" className="text-[11px] text-[var(--ui-text-muted)]">
              Watermark Kecil (Opsional)
            </label>
            <input
              id="watermark-input"
              type="text"
              value={settings.watermark}
              onChange={(e) => onChange({ watermark: e.target.value })}
              placeholder={APP_NAME}
              className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-input)] px-3 py-2 text-xs text-[var(--ui-text)] placeholder:text-[var(--ui-text-muted)]/60 focus:outline-none focus:ring-2 focus:ring-[var(--ui-accent-ring)]"
            />
          </div>
        </div>
      </section>

      <section className="space-y-3.5 border-t border-[var(--ui-border)] pt-5">
        <SectionTitle>Tipografi ({FONT_OPTIONS.length} Font)</SectionTitle>
        <div className="grid grid-cols-1 gap-2.5">
          <div className="space-y-1">
            <label htmlFor="title-font-select" className="text-[11px] text-[var(--ui-text-muted)]">
              Font Judul
            </label>
            <select
              id="title-font-select"
              value={settings.titleFont}
              onChange={(e) => onChange({ titleFont: e.target.value as FontChoice })}
              className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-input)] px-3 py-2 text-xs text-[var(--ui-text)] focus:outline-none focus:ring-2 focus:ring-[var(--ui-accent-ring)]"
            >
              {FONT_OPTIONS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="artist-font-select" className="text-[11px] text-[var(--ui-text-muted)]">
              Font Artis
            </label>
            <select
              id="artist-font-select"
              value={settings.artistFont}
              onChange={(e) => onChange({ artistFont: e.target.value as FontChoice })}
              className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-input)] px-3 py-2 text-xs text-[var(--ui-text)] focus:outline-none focus:ring-2 focus:ring-[var(--ui-accent-ring)]"
            >
              {FONT_OPTIONS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <ColorSwatchInput
          label="Warna Teks Judul"
          value={settings.titleColor}
          onChange={(titleColor) => onChange({ titleColor })}
        />

        <SliderRow
          label="Ukuran Judul"
          value={settings.titleSize}
          min={0.65}
          max={1.65}
          step={0.05}
          displayValue={`${Math.round(settings.titleSize * 100)}%`}
          onChange={(titleSize) => onChange({ titleSize })}
        />

        <SliderRow
          label="Letter Spacing"
          value={settings.titleTracking}
          min={0}
          max={0.35}
          step={0.01}
          displayValue={`${settings.titleTracking.toFixed(2)} em`}
          onChange={(titleTracking) => onChange({ titleTracking })}
        />

        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--ui-text-muted)]">Posisi Teks</span>
          <SegmentedControl<TextPosition>
            ariaLabel="Posisi teks judul"
            value={settings.textPosition}
            onChange={(textPosition) => onChange({ textPosition })}
            options={[
              { value: 'top', label: 'Atas' },
              { value: 'center', label: 'Tengah' },
              { value: 'bottom', label: 'Bawah' },
            ]}
          />
        </div>
      </section>

      <section className="space-y-3.5 border-t border-[var(--ui-border)] pt-5">
        <SectionTitle>Logo & Branding (.PNG)</SectionTitle>
        <input
          ref={logoInputRef}
          type="file"
          accept=".png,.jpg,.jpeg,.webp,image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadLogo(file);
            e.target.value = '';
          }}
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => logoInputRef.current?.click()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-2.5 text-xs font-medium text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-surface-hover)]"
          >
            <ImagePlus className="h-3.5 w-3.5 text-[var(--ui-accent)]" aria-hidden="true" />
            {logoName ? 'Ganti Logo' : 'Upload Logo (.PNG)'}
          </button>
          {logoName ? (
            <button
              type="button"
              onClick={onClearLogo}
              aria-label="Hapus logo"
              className="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] p-2.5 text-[var(--ui-text-muted)] transition-colors hover:text-red-500"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {logoName ? (
          <p className="truncate text-[11px] text-[var(--ui-text-muted)]">Aktif: {logoName}</p>
        ) : null}

        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--ui-text-muted)]">Posisi Logo</span>
          <SegmentedControl<LogoPosition>
            ariaLabel="Posisi logo"
            value={settings.logoPosition}
            onChange={(logoPosition) => onChange({ logoPosition })}
            options={[
              { value: 'center', label: 'Tengah' },
              { value: 'top-left', label: 'Kiri' },
              { value: 'top-right', label: 'Kanan' },
              { value: 'bottom-right', label: 'Sudut' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--ui-text-muted)]">Bentuk Logo</span>
          <SegmentedControl<LogoShape>
            ariaLabel="Bentuk logo"
            value={settings.logoShape}
            onChange={(logoShape) => onChange({ logoShape })}
            options={[
              { value: 'circle', label: 'Lingkaran' },
              { value: 'square', label: 'Kotak' },
              { value: 'original', label: 'Asli' },
            ]}
          />
        </div>

        <SliderRow
          label="Ukuran Logo"
          value={settings.logoSize}
          min={48}
          max={220}
          step={2}
          displayValue={`${settings.logoSize} px`}
          onChange={(logoSize) => onChange({ logoSize })}
        />

        <ToggleRow
          label="Glow Emblem"
          description="Pendar halus di tepi logo"
          checked={settings.logoGlow}
          onChange={(logoGlow) => onChange({ logoGlow })}
        />

        {settings.logoGlow ? (
          <ColorSwatchInput
            label="Warna Glow Logo"
            value={settings.logoGlowColor}
            onChange={(logoGlowColor) => onChange({ logoGlowColor })}
          />
        ) : null}
      </section>
    </div>
  );
}
