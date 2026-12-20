import { useRef } from 'react';
import { ImagePlus, Trash2, Video } from 'lucide-react';
import type { VisualizerSettings } from '../../types/studio';
import { BACKGROUND_PRESETS } from '../../utils/presets';
import { SectionTitle, SliderRow, ToggleRow } from '../StudioPrimitives';

interface BackgroundTabProps {
  settings: VisualizerSettings;
  customBgName: string | null;
  onChange: (patch: Partial<VisualizerSettings>) => void;
  onUploadBackground: (file: File) => void;
  onClearBackground: () => void;
}

export function BackgroundTab({
  settings,
  customBgName,
  onChange,
  onUploadBackground,
  onClearBackground,
}: BackgroundTabProps) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <SectionTitle>Media Background</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          <input
            ref={imageInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadBackground(file);
              e.target.value = '';
            }}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept=".mp4,.webm,video/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadBackground(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-2.5 text-xs font-medium text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-surface-hover)]"
          >
            <ImagePlus className="h-3.5 w-3.5 text-[var(--ui-accent)]" aria-hidden="true" />
            Gambar
          </button>

          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-2.5 text-xs font-medium text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-surface-hover)]"
          >
            <Video className="h-3.5 w-3.5 text-[var(--ui-accent)]" aria-hidden="true" />
            Video Loop
          </button>
        </div>

        {customBgName ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-2 text-xs">
            <span className="truncate text-[var(--ui-text-secondary)]">{customBgName}</span>
            <button
              type="button"
              onClick={onClearBackground}
              aria-label="Hapus media background"
              className="shrink-0 text-[var(--ui-text-muted)] transition-colors hover:text-red-500"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </section>

      <section className="space-y-3 border-t border-[var(--ui-border)] pt-5">
        <SectionTitle>Preset Atmosferik ({BACKGROUND_PRESETS.length})</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          {BACKGROUND_PRESETS.map((preset) => {
            const active =
              settings.bgType === 'preset' && settings.bgPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onChange({ bgType: 'preset', bgPreset: preset.id })
                }
                className={`group relative h-16 overflow-hidden rounded-lg text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] ${
                  active
                    ? 'ring-2 ring-[var(--ui-accent)]'
                    : 'ring-1 ring-[var(--ui-border-strong)] hover:ring-[var(--ui-accent-ring)]'
                }`}
              >
                {preset.kind === 'photo' && preset.imageSrc ? (
                  <img
                    src={preset.imageSrc}
                    alt={preset.label}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover brightness-75 transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div
                    className="h-full w-full"
                    style={{
                      background: `linear-gradient(135deg, ${preset.colors[0]}, ${preset.colors[1]})`,
                    }}
                  />
                )}
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2 py-1.5 text-[11px] font-medium text-zinc-100">
                  {preset.label}
                </span>
              </button>
            );
          })}
        </div>
        <ToggleRow
          label="Animasi Cahaya Gradien"
          description="Gerakan halus pada latar belakang gradien"
          checked={settings.bgAnimated}
          onChange={(bgAnimated) => onChange({ bgAnimated })}
        />
      </section>

      <section className="space-y-4 border-t border-[var(--ui-border)] pt-5">
        <SectionTitle>Overlay Sinematik</SectionTitle>
        <SliderRow
          label="Brightness / Dimmer"
          value={settings.bgBrightness}
          min={0.15}
          max={1.15}
          step={0.01}
          displayValue={`${Math.round(settings.bgBrightness * 100)}%`}
          onChange={(bgBrightness) => onChange({ bgBrightness })}
        />
        <SliderRow
          label="Intensitas Blur"
          value={settings.bgBlur}
          min={0}
          max={18}
          step={1}
          displayValue={`${settings.bgBlur} px`}
          onChange={(bgBlur) => onChange({ bgBlur })}
        />
        <SliderRow
          label="Vignette (Gelap di Tepi)"
          value={settings.bgVignette}
          min={0}
          max={0.95}
          step={0.01}
          displayValue={`${Math.round(settings.bgVignette * 100)}%`}
          onChange={(bgVignette) => onChange({ bgVignette })}
        />
        <SliderRow
          label="Film Grain"
          value={settings.bgGrain}
          min={0}
          max={0.35}
          step={0.01}
          displayValue={`${Math.round(settings.bgGrain * 100)}%`}
          onChange={(bgGrain) => onChange({ bgGrain })}
        />
      </section>
    </div>
  );
}
