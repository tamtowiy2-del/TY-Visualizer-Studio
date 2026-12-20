export type AspectRatio = '16:9' | '9:16' | '1:1';

export type VisualizerMode =
  | 'radial'
  | 'bars'
  | 'dualwave'
  | 'particles'
  | 'vinyl'
  | 'orbit'
  | 'horizon'
  | 'starburst'
  | 'tunnel'
  | 'wavebar';

export type ColorScheme = 'solid' | 'gradient2' | 'gradient3' | 'rainbow';

export type BackgroundSourceType = 'preset' | 'image' | 'video';

export type BackgroundPresetId =
  | 'melancholic-dusk'
  | 'midnight-ember'
  | 'obsidian-indigo'
  | 'studio-photo'
  | 'dusk-photo'
  | 'rainy-photo'
  | 'aurora-photo'
  | 'neon-rain-photo'
  | 'stage-haze-photo'
  | 'misty-forest-photo';

export type FontChoice =
  | 'cinzel'
  | 'serif'
  | 'serifItalic'
  | 'sans'
  | 'dmSans'
  | 'inter'
  | 'montserrat'
  | 'poppins'
  | 'spaceGrotesk'
  | 'display'
  | 'bebas'
  | 'orbitron'
  | 'cormorant'
  | 'hand'
  | 'pacifico'
  | 'mono';

export type TextPosition = 'top' | 'center' | 'bottom' | 'lower-third';

export type LogoPosition = 'center' | 'top-left' | 'top-right' | 'bottom-right';

export type LogoShape = 'circle' | 'square' | 'original';

export type LyricAnimation =
  | 'karaoke'
  | 'fade'
  | 'slideUp'
  | 'slideLeft'
  | 'softGlow'
  | 'fadeGlow'
  | 'typewriter'
  | 'bounce'
  | 'zoomIn'
  | 'blurReveal';

export type ParticleType =
  | 'embers'
  | 'dust'
  | 'stars'
  | 'snow'
  | 'bokeh'
  | 'rain'
  | 'fireflies'
  | 'petals';

export type LyricPosition = 'bottom' | 'center' | 'top';

export type FftSize = 64 | 128 | 256 | 512 | 1024 | 2048;

export type SidebarTab = 'visual' | 'background' | 'text' | 'lyrics' | 'audio';

export type ExportResolution = '720p' | '1080p' | '2k' | '4k';

export type ExportFps = 30 | 60;

export type ThemeMode = 'dark' | 'light';

export type ThemeId =
  | 'dark-amber'
  | 'dark-cyan'
  | 'dark-violet'
  | 'dark-emerald'
  | 'dark-rose'
  | 'dark-blue'
  | 'light-amber'
  | 'light-cyan'
  | 'light-violet'
  | 'light-emerald'
  | 'light-rose'
  | 'light-blue';

export type PresetId =
  | 'melancholic-slow-rock'
  | 'neon-club'
  | 'minimalist-studio'
  | 'classic-vinyl'
  | 'cyber-pulse'
  | 'aurora-chill'
  | 'gold-orchestra'
  | 'midnight-trap'
  | 'retro-synthwave'
  | 'zen-lofi';

export interface LyricWord {
  time: number; // seconds, >= 0
  text: string;
  endTime?: number; // optional explicit end timestamp
}

export interface LyricLine {
  id: string;
  time: number; // seconds, >= 0
  text: string;
  words?: LyricWord[];
}

export interface VisualizerSettings {
  // Layout
  aspectRatio: AspectRatio;

  // Visual
  mode: VisualizerMode;
  ambientDust: boolean;
  particleTypes: ParticleType[];
  mirrorBars: boolean;
  barOrientation: 'horizontal' | 'vertical';
  barCount: number;
  lineThickness: number;
  radialRadius: number; // 0.14 - 0.34 relative to min dimension
  colorScheme: ColorScheme;
  color1: string;
  color2: string;
  color3: string;
  glowIntensity: number; // 0 - 1
  particleSpeed: number; // 0.2 - 2.5

  // Background
  bgType: BackgroundSourceType;
  bgPreset: BackgroundPresetId;
  bgBrightness: number; // 0.15 - 1.2 (dimmer)
  bgBlur: number; // 0 - 20 px
  bgVignette: number; // 0 - 1
  bgGrain: number; // 0 - 0.4
  bgAnimated: boolean;

  // Text & Logo
  songTitle: string;
  artistName: string;
  watermark: string;
  titleFont: FontChoice;
  artistFont: FontChoice;
  titleColor: string;
  titleSize: number; // relative scale multiplier 0.6 - 1.8
  titleTracking: number; // em
  textPosition: TextPosition;
  logoPosition: LogoPosition;
  logoShape: LogoShape;
  logoSize: number; // px in 1080p-normalized space
  logoGlow: boolean;
  logoGlowColor: string;

  // Lyrics
  showLyrics: boolean;
  lyricFont: FontChoice;
  lyricSize: number; // px relative to 720p height baseline
  lyricColor: string;
  lyricPosition: LyricPosition;
  lyricAnimation: LyricAnimation;
  lyricTimingOffsetMs: number; // -500 to +500 ms (positive = earlier / lead vocals)
  lyricVocalSync: boolean;
  lyricShowNextLine: boolean;

  // Audio Effects
  fftSize: FftSize;
  smoothing: number; // 0 - 0.96
  bassSensitivity: number; // 0.4 - 2.5
  trebleSensitivity: number; // 0.4 - 2.5
  bassPulseEnabled: boolean;
  bassPulseStrength: number; // 0 - 0.12 (0.03 => 1.00 - 1.03 zoom)
  pulseTargetBg: boolean;
  pulseTargetLogo: boolean;
  pulseTargetBorder: boolean;
}

export interface StudioPreset {
  id: PresetId;
  name: string;
  subtitle: string;
  settings: Partial<VisualizerSettings>;
  accent: string;
}

export interface AudioSourceInfo {
  type: 'none' | 'file';
  name: string;
  mimeType: string;
  duration: number;
  sizeBytes: number;
}
