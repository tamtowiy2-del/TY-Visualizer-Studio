import {
  AudioLines,
  Image,
  RotateCcw,
  Sliders,
  Subtitles,
  Type,
} from 'lucide-react';
import type {
  AudioSourceInfo,
  LyricLine,
  PresetId,
  SidebarTab,
  VisualizerSettings,
} from '../types/studio';
import { STUDIO_PRESETS } from '../utils/presets';
import { AudioEffectsTab } from './tabs/AudioEffectsTab';
import { BackgroundTab } from './tabs/BackgroundTab';
import { LyricsTab } from './tabs/LyricsTab';
import { TextLogoTab } from './tabs/TextLogoTab';
import { VisualTab } from './tabs/VisualTab';

interface ControlSidebarProps {
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  settings: VisualizerSettings;
  activePresetId: PresetId | null;
  onApplyPreset: (presetId: PresetId) => void;
  onReset: () => void;
  onChange: (patch: Partial<VisualizerSettings>) => void;
  customBgName: string | null;
  onUploadBackground: (file: File) => void;
  onClearBackground: () => void;
  logoName: string | null;
  onUploadLogo: (file: File) => void;
  onClearLogo: () => void;
  lyrics: LyricLine[];
  currentTime: number;
  audioSource: AudioSourceInfo;
  audioFile: File | null;
  onLyricsChange: (lines: LyricLine[]) => void;
  onShiftLine: (id: string, delta: number) => void;
  onShiftAll: (delta: number) => void;
  onTapSyncLine: (id: string) => void;
  onSeekToTime: (time: number) => void;
}

const TABS: Array<{ id: SidebarTab; label: string; icon: typeof Sliders }> = [
  { id: 'visual', label: 'Visual', icon: Sliders },
  { id: 'background', label: 'Latar', icon: Image },
  { id: 'text', label: 'Teks', icon: Type },
  { id: 'lyrics', label: 'Lirik', icon: Subtitles },
  { id: 'audio', label: 'Audio', icon: AudioLines },
];

export function ControlSidebar({
  activeTab,
  onTabChange,
  settings,
  activePresetId,
  onApplyPreset,
  onReset,
  onChange,
  customBgName,
  onUploadBackground,
  onClearBackground,
  logoName,
  onUploadLogo,
  onClearLogo,
  lyrics,
  currentTime,
  audioSource,
  audioFile,
  onLyricsChange,
  onShiftLine,
  onShiftAll,
  onTapSyncLine,
  onSeekToTime,
}: ControlSidebarProps) {
  return (
    <aside
      aria-label="Panel pengaturan visualizer"
      className="flex w-full shrink-0 flex-col border-t border-[var(--ui-border)] bg-[var(--ui-sidebar)] lg:h-full lg:w-[348px] lg:border-l lg:border-t-0 xl:w-[372px]"
    >
      {/* Quick Presets Strip (10 curated presets in clean scrollable 2-col grid) */}
      <div className="shrink-0 border-b border-[var(--ui-border)] px-4 py-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ui-text-muted)]">
            Quick Presets ({STUDIO_PRESETS.length})
          </span>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
            title="Reset semua pengaturan"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset
          </button>
        </div>
        <div className="grid max-h-[208px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
          {STUDIO_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => onApplyPreset(preset.id)}
                title={preset.subtitle}
                className={`rounded-lg px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] ${
                  active
                    ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)] ring-1 ring-[var(--ui-accent-ring)]'
                    : 'border border-[var(--ui-border)] bg-[var(--ui-surface)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]'
                }`}
              >
                <span className="flex items-center gap-1.5 text-[11px] font-medium">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/20 dark:ring-white/20"
                    style={{ backgroundColor: preset.accent }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{preset.name}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tabs */}
      <nav
        role="tablist"
        aria-label="Kategori pengaturan"
        className="grid shrink-0 grid-cols-5 border-b border-[var(--ui-border)] bg-[var(--ui-tabbar)]"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(tab.id)}
              className={`relative flex flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ui-accent-ring)] ${
                active
                  ? 'text-[var(--ui-accent-text)]'
                  : 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="whitespace-nowrap">{tab.label}</span>
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[var(--ui-accent)]"
                />
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Active tab panel */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-8">
        {activeTab === 'visual' ? (
          <VisualTab settings={settings} onChange={onChange} />
        ) : null}
        {activeTab === 'background' ? (
          <BackgroundTab
            settings={settings}
            customBgName={customBgName}
            onChange={onChange}
            onUploadBackground={onUploadBackground}
            onClearBackground={onClearBackground}
          />
        ) : null}
        {activeTab === 'text' ? (
          <TextLogoTab
            settings={settings}
            logoName={logoName}
            onChange={onChange}
            onUploadLogo={onUploadLogo}
            onClearLogo={onClearLogo}
          />
        ) : null}
        {activeTab === 'lyrics' ? (
          <LyricsTab
            settings={settings}
            lyrics={lyrics}
            currentTime={currentTime}
            audioSource={audioSource}
            audioFile={audioFile}
            onChange={onChange}
            onLyricsChange={onLyricsChange}
            onShiftLine={onShiftLine}
            onShiftAll={onShiftAll}
            onTapSyncLine={onTapSyncLine}
            onSeekToTime={onSeekToTime}
          />
        ) : null}
        {activeTab === 'audio' ? (
          <AudioEffectsTab settings={settings} onChange={onChange} />
        ) : null}
      </div>
    </aside>
  );
}
