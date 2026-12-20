import type { LyricLine, ParticleType, VisualizerSettings } from '../types/studio';
import {
  findActiveLyricIndex,
  getLyricTransitionProgress,
  getLyricWordProgress,
} from './lrc';
import { BACKGROUND_PRESETS, FONT_FAMILY_MAP, isItalicFont } from './presets';
import {
  clamp,
  computeBassEnergy,
  computePulseScale,
  computeTrebleEnergy,
  computeVocalEnergy,
  rgba,
  samplePaletteColor,
} from './studioMath';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  hueOffset: number;
  life: number;
  phase: number;
  rot: number;
  rotSpeed: number;
}

const PARTICLE_COUNTS: Record<ParticleType, number> = {
  embers: 46,
  dust: 56,
  stars: 68,
  snow: 54,
  bokeh: 16,
  rain: 74,
  fireflies: 30,
  petals: 28,
};

export interface RenderContextState {
  width: number;
  height: number;
  timeSeconds: number;
  animTime: number;
  isPlaying: boolean;
  frequencyData: Uint8Array;
  timeDomainData: Uint8Array;
  settings: VisualizerSettings;
  lyrics: LyricLine[];
  bgImage: HTMLImageElement | null;
  bgVideo: HTMLVideoElement | null;
  presetImages: Record<string, HTMLImageElement>;
  logoImage: HTMLImageElement | null;
}

export class VisualizerRenderer {
  private particlePools: Record<ParticleType, Particle[]>;
  private grainCanvas: HTMLCanvasElement | null = null;
  private grainPattern: CanvasPattern | null = null;
  private vinylAngle = 0;
  private smoothedBass = 0;
  private smoothedVocal = 0;
  private lastAnimTime = 0;
  private bgCacheCanvas: HTMLCanvasElement | null = null;
  private bgCacheKey = '';
  private glowSpriteCanvas: HTMLCanvasElement | null = null;
  private glowSpriteKey = '';

  constructor() {
    this.particlePools = {
      embers: this.createParticlePool('embers'),
      dust: this.createParticlePool('dust'),
      stars: this.createParticlePool('stars'),
      snow: this.createParticlePool('snow'),
      bokeh: this.createParticlePool('bokeh'),
      rain: this.createParticlePool('rain'),
      fireflies: this.createParticlePool('fireflies'),
      petals: this.createParticlePool('petals'),
    };
    if (typeof document !== 'undefined') {
      this.grainCanvas = this.createGrainTile(160);
      const tmpCtx = this.grainCanvas.getContext('2d');
      if (tmpCtx) {
        this.grainPattern = tmpCtx.createPattern(this.grainCanvas, 'repeat');
      }
      this.bgCacheCanvas = document.createElement('canvas');
      this.glowSpriteCanvas = document.createElement('canvas');
      this.glowSpriteCanvas.width = 48;
      this.glowSpriteCanvas.height = 48;
    }
  }

  private getGlowSprite(hexColor: string): HTMLCanvasElement | null {
    if (!this.glowSpriteCanvas) return null;
    if (this.glowSpriteKey === hexColor) return this.glowSpriteCanvas;
    const gctx = this.glowSpriteCanvas.getContext('2d');
    if (!gctx) return null;
    gctx.clearRect(0, 0, 48, 48);
    const g = gctx.createRadialGradient(24, 24, 0, 24, 24, 24);
    g.addColorStop(0, rgba(hexColor, 1));
    g.addColorStop(0.28, rgba(hexColor, 0.52));
    g.addColorStop(0.65, rgba(hexColor, 0.14));
    g.addColorStop(1, rgba(hexColor, 0));
    gctx.fillStyle = g;
    gctx.fillRect(0, 0, 48, 48);
    this.glowSpriteKey = hexColor;
    return this.glowSpriteCanvas;
  }

  private createParticlePool(kind: ParticleType): Particle[] {
    const count = PARTICLE_COUNTS[kind];
    return Array.from({ length: count }, () => {
      if (kind === 'snow') {
        return {
          x: Math.random(),
          y: Math.random(),
          vx: (Math.random() - 0.5) * 0.014,
          vy: 0.032 + Math.random() * 0.048,
          size: 1.4 + Math.random() * 2.8,
          alpha: 0.35 + Math.random() * 0.55,
          hueOffset: Math.random(),
          life: Math.random() * 6,
          phase: Math.random() * Math.PI * 2,
          rot: 0,
          rotSpeed: 0,
        };
      }
      if (kind === 'rain') {
        return {
          x: Math.random(),
          y: Math.random(),
          vx: -0.08 - Math.random() * 0.03,
          vy: 0.52 + Math.random() * 0.36,
          size: 10 + Math.random() * 14,
          alpha: 0.14 + Math.random() * 0.28,
          hueOffset: Math.random(),
          life: Math.random(),
          phase: Math.random() * Math.PI * 2,
          rot: 0,
          rotSpeed: 0,
        };
      }
      if (kind === 'bokeh') {
        return {
          x: Math.random(),
          y: Math.random(),
          vx: (Math.random() - 0.5) * 0.012,
          vy: (Math.random() - 0.5) * 0.01,
          size: 16 + Math.random() * 34,
          alpha: 0.06 + Math.random() * 0.11,
          hueOffset: Math.random(),
          life: Math.random() * 10,
          phase: Math.random() * Math.PI * 2,
          rot: 0,
          rotSpeed: 0,
        };
      }
      if (kind === 'stars') {
        return {
          x: Math.random(),
          y: Math.random() * 0.88,
          vx: 0,
          vy: 0,
          size: 0.9 + Math.random() * 2.1,
          alpha: 0.22 + Math.random() * 0.68,
          hueOffset: Math.random(),
          life: Math.random() * 12,
          phase: Math.random() * Math.PI * 2,
          rot: 0,
          rotSpeed: 0,
        };
      }
      if (kind === 'fireflies') {
        return {
          x: Math.random(),
          y: 0.1 + Math.random() * 0.82,
          vx: (Math.random() - 0.5) * 0.025,
          vy: (Math.random() - 0.5) * 0.02,
          size: 1.8 + Math.random() * 2.4,
          alpha: 0.35 + Math.random() * 0.6,
          hueOffset: Math.random(),
          life: Math.random() * 10,
          phase: Math.random() * Math.PI * 2,
          rot: 0,
          rotSpeed: 0,
        };
      }
      if (kind === 'petals') {
        return {
          x: Math.random(),
          y: Math.random(),
          vx: 0.01 + Math.random() * 0.025,
          vy: 0.036 + Math.random() * 0.045,
          size: 3.4 + Math.random() * 3.8,
          alpha: 0.26 + Math.random() * 0.44,
          hueOffset: Math.random(),
          life: Math.random() * 10,
          phase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 2.6,
        };
      }
      if (kind === 'dust') {
        return {
          x: Math.random(),
          y: Math.random(),
          vx: (Math.random() - 0.5) * 0.01,
          vy: (Math.random() - 0.5) * 0.008 - 0.003,
          size: 0.7 + Math.random() * 1.5,
          alpha: 0.14 + Math.random() * 0.42,
          hueOffset: Math.random(),
          life: Math.random() * 8,
          phase: Math.random() * Math.PI * 2,
          rot: 0,
          rotSpeed: 0,
        };
      }
      // embers default
      return {
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.018,
        vy: -(0.016 + Math.random() * 0.034),
        size: 1.0 + Math.random() * 2.4,
        alpha: 0.24 + Math.random() * 0.62,
        hueOffset: Math.random(),
        life: Math.random() * 8,
        phase: Math.random() * Math.PI * 2,
        rot: 0,
        rotSpeed: 0,
      };
    });
  }

  private createGrainTile(size: number): HTMLCanvasElement {
    const tile = document.createElement('canvas');
    tile.width = size;
    tile.height = size;
    const tctx = tile.getContext('2d');
    if (!tctx) return tile;
    const img = tctx.createImageData(size, size);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = Math.floor(Math.random() * 255);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    tctx.putImageData(img, 0, 0);
    return tile;
  }

  public render(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
    const { width, height, animTime, settings, isPlaying } = state;
    const dt = this.lastAnimTime > 0 ? Math.min(0.08, Math.max(0.001, animTime - this.lastAnimTime)) : 0.016;
    this.lastAnimTime = animTime;

    // Gentle synthetic frequency wave when idle so preview feels alive before audio starts
    let freq = state.frequencyData;
    let timeData = state.timeDomainData;
    let maxVal = 0;
    for (let i = 0; i < freq.length; i++) {
      if (freq[i] > maxVal) maxVal = freq[i];
    }
    if (!isPlaying || maxVal < 4) {
      const synthFreq = new Uint8Array(Math.max(32, settings.fftSize / 2));
      const synthTime = new Uint8Array(Math.max(64, settings.fftSize));
      for (let i = 0; i < synthFreq.length; i++) {
        const u = i / synthFreq.length;
        const envelope = Math.exp(-u * 2.5);
        const wave =
          0.5 +
          0.32 * Math.sin(animTime * 1.6 - i * 0.22) +
          0.18 * Math.sin(animTime * 0.8 + i * 0.11);
        synthFreq[i] = Math.round(clamp(wave * envelope * (isPlaying ? 120 : 88), 0, 255));
      }
      for (let i = 0; i < synthTime.length; i++) {
        const u = i / synthTime.length;
        const w =
          Math.sin(u * Math.PI * 6 + animTime * 2.2) * 0.16 +
          Math.sin(u * Math.PI * 14 - animTime * 1.3) * 0.06;
        synthTime[i] = Math.round(128 + w * 120);
      }
      freq = synthFreq;
      timeData = synthTime;
    }

    const rawBass = computeBassEnergy(freq, settings.bassSensitivity);
    this.smoothedBass += (rawBass - this.smoothedBass) * clamp(1 - settings.smoothing * 0.82, 0.08, 0.45);
    const treble = computeTrebleEnergy(freq, settings.trebleSensitivity);
    const rawVocal = computeVocalEnergy(freq, Math.max(0.85, (settings.bassSensitivity + settings.trebleSensitivity) * 0.52));
    // Fast attack so lyric highlights react immediately when singer attacks a word
    const vocalBlend = rawVocal > this.smoothedVocal ? 0.65 : 0.18;
    this.smoothedVocal += (rawVocal - this.smoothedVocal) * vocalBlend;
    const bassScale = computePulseScale(
      this.smoothedBass,
      settings.bassPulseEnabled,
      settings.bassPulseStrength
    );

    const minDim = Math.min(width, height);
    const scaleFactor = minDim / 720;

    ctx.save();
    ctx.clearRect(0, 0, width, height);

    // 1. Background layer with optional bass pulse zoom
    this.drawBackground(ctx, state, bassScale, animTime);

    // 2. Multi-layer light particles (embers, dust, stars, snow, bokeh, rain, fireflies, petals)
    const activeTypes = settings.particleTypes?.length ? settings.particleTypes : [];
    const renderTypes: ParticleType[] =
      activeTypes.length > 0
        ? activeTypes
        : settings.mode === 'particles'
          ? ['embers', 'dust']
          : [];
    if ((settings.ambientDust || settings.mode === 'particles') && renderTypes.length > 0) {
      this.updateAndDrawParticles(
        ctx,
        width,
        height,
        dt,
        this.smoothedBass,
        treble,
        settings,
        settings.mode === 'particles',
        renderTypes,
        animTime
      );
    }

    // 3. Visualizer layer
    const centerY =
      height *
      (settings.mode === 'bars' || settings.mode === 'horizon' || settings.mode === 'wavebar'
        ? 0.47
        : settings.mode === 'dualwave'
          ? 0.46
          : 0.44);
    const centerX = width * 0.5;

    ctx.save();
    if (settings.mode === 'radial') {
      this.drawRadialSpectrum(ctx, centerX, centerY, minDim, freq, settings, bassScale, animTime);
    } else if (settings.mode === 'bars') {
      this.drawLinearBars(ctx, width, height, centerY, freq, settings, scaleFactor);
    } else if (settings.mode === 'dualwave') {
      this.drawDualWave(ctx, width, height, centerY, timeData, freq, settings, scaleFactor, animTime);
    } else if (settings.mode === 'particles') {
      // Subtle center core halo for particle burst mode
      this.drawParticleCore(ctx, centerX, centerY, minDim, this.smoothedBass, settings, animTime);
    } else if (settings.mode === 'vinyl') {
      this.vinylAngle += dt * (isPlaying ? 0.52 + this.smoothedBass * 0.25 : 0.14);
      this.drawVinylDisc(
        ctx,
        centerX,
        centerY,
        minDim,
        freq,
        settings,
        bassScale,
        this.vinylAngle,
        state.logoImage
      );
    } else if (settings.mode === 'orbit') {
      this.drawOrbitRings(ctx, centerX, centerY, minDim, freq, settings, bassScale, animTime);
    } else if (settings.mode === 'horizon') {
      this.drawAuroraHorizon(ctx, width, height, centerY, freq, settings, this.smoothedBass, animTime);
    } else if (settings.mode === 'starburst') {
      this.drawStarburstRays(ctx, centerX, centerY, minDim, freq, settings, bassScale, animTime);
    } else if (settings.mode === 'tunnel') {
      this.drawBassTunnel(ctx, centerX, centerY, width, height, minDim, freq, settings, this.smoothedBass, animTime);
    } else if (settings.mode === 'wavebar') {
      this.drawWaveBarHybrid(ctx, width, height, centerY, timeData, freq, settings, scaleFactor, animTime);
    }
    ctx.restore();

    // 4. Logo / Branding emblem (skip center logo if vinyl already drew it inside disc)
    if (
      state.logoImage &&
      !(settings.mode === 'vinyl' && settings.logoPosition === 'center')
    ) {
      this.drawLogo(
        ctx,
        state.logoImage,
        width,
        height,
        centerX,
        centerY,
        minDim,
        settings,
        scaleFactor,
        settings.pulseTargetLogo ? bassScale : 1
      );
    } else if (
      !state.logoImage &&
      settings.logoPosition === 'center' &&
      (settings.mode === 'radial' || settings.mode === 'orbit' || settings.mode === 'starburst')
    ) {
      // Subtle editorial center ring mark when no custom logo is uploaded yet
      this.drawDefaultCenterEmblem(
        ctx,
        centerX,
        centerY,
        minDim,
        settings,
        settings.pulseTargetLogo ? bassScale : 1,
        this.smoothedBass
      );
    }

    // 5. Text metadata (Title, Artist, Watermark)
    this.drawMetadata(ctx, width, height, centerY, minDim, settings, scaleFactor);

    // 6. Synchronized Lyrics (word-by-word + vocal-sensitive timing)
    if (settings.showLyrics && state.lyrics.length > 0) {
      this.drawLyrics(
        ctx,
        width,
        height,
        state.lyrics,
        state.timeSeconds,
        settings,
        scaleFactor,
        settings.lyricVocalSync ? clamp(this.smoothedVocal, 0, 1.2) : 0
      );
    }

    // 7. Cinematic Vignette, Grain & optional Bass Border Pulse
    this.drawAtmosphereOverlays(ctx, width, height, settings, this.smoothedBass, animTime);

    ctx.restore();
  }

  private drawBackground(
    ctx: CanvasRenderingContext2D,
    state: RenderContextState,
    bassScale: number,
    animTime: number
  ): void {
    const { width, height, settings } = state;
    const zoom = settings.pulseTargetBg ? bassScale : 1;

    ctx.save();
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, width, height);

    const renderCachedImage = (img: HTMLImageElement, cacheTag: string) => {
      if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
      const cacheKey = `${cacheTag}|${width}x${height}|b${settings.bgBlur}|br${settings.bgBrightness.toFixed(2)}|g${settings.bgGrain.toFixed(2)}|v${settings.bgVignette.toFixed(2)}`;
      if (this.bgCacheCanvas && this.bgCacheKey !== cacheKey) {
        this.bgCacheCanvas.width = width;
        this.bgCacheCanvas.height = height;
        const cctx = this.bgCacheCanvas.getContext('2d');
        if (cctx) {
          cctx.clearRect(0, 0, width, height);
          const canvasRatio = width / height;
          const mediaRatio = img.naturalWidth / img.naturalHeight;
          let drawW = width;
          let drawH = height;
          if (mediaRatio > canvasRatio) {
            drawH = height;
            drawW = height * mediaRatio;
          } else {
            drawW = width;
            drawH = width / mediaRatio;
          }
          const padScale = 1 + (settings.bgBlur > 0 ? 0.08 : 0.02);
          drawW *= padScale;
          drawH *= padScale;
          const dx = (width - drawW) / 2;
          const dy = (height - drawH) / 2;

          if (settings.bgBlur > 0) {
            const blurFactor = Math.max(0.12, 1 / (1 + settings.bgBlur * 0.45));
            const tw = Math.max(64, Math.round(drawW * blurFactor));
            const th = Math.max(36, Math.round(drawH * blurFactor));
            const tmp = document.createElement('canvas');
            tmp.width = tw;
            tmp.height = th;
            const tctx = tmp.getContext('2d');
            if (tctx) {
              tctx.drawImage(img, 0, 0, tw, th);
              cctx.imageSmoothingEnabled = true;
              cctx.imageSmoothingQuality = 'high';
              cctx.drawImage(tmp, dx, dy, drawW, drawH);
            } else {
              cctx.drawImage(img, dx, dy, drawW, drawH);
            }
          } else {
            cctx.drawImage(img, dx, dy, drawW, drawH);
          }

          const dimAlpha = clamp(1 - settings.bgBrightness, 0, 0.9);
          if (dimAlpha > 0.01) {
            cctx.fillStyle = `rgba(9, 9, 11, ${dimAlpha.toFixed(3)})`;
            cctx.fillRect(0, 0, width, height);
          } else if (settings.bgBrightness > 1.02) {
            cctx.fillStyle = `rgba(255, 255, 255, ${clamp((settings.bgBrightness - 1) * 0.35, 0, 0.25).toFixed(3)})`;
            cctx.fillRect(0, 0, width, height);
          }

          // Baked dusk scrim
          const scrim = cctx.createLinearGradient(0, 0, 0, height);
          scrim.addColorStop(0, 'rgba(9, 9, 11, 0.32)');
          scrim.addColorStop(0.48, 'rgba(9, 9, 11, 0.12)');
          scrim.addColorStop(1, 'rgba(9, 9, 11, 0.66)');
          cctx.fillStyle = scrim;
          cctx.fillRect(0, 0, width, height);

          // Baked film grain
          if (settings.bgGrain > 0.01 && this.grainPattern) {
            cctx.save();
            cctx.globalAlpha = clamp(settings.bgGrain * 0.42, 0, 0.2);
            cctx.fillStyle = this.grainPattern;
            cctx.fillRect(0, 0, width, height);
            cctx.restore();
          }

          // Baked vignette
          if (settings.bgVignette > 0.01) {
            const vig = cctx.createRadialGradient(
              width * 0.5,
              height * 0.48,
              Math.min(width, height) * 0.28,
              width * 0.5,
              height * 0.5,
              Math.max(width, height) * 0.72
            );
            vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
            vig.addColorStop(1, `rgba(0, 0, 0, ${clamp(settings.bgVignette, 0, 0.96).toFixed(3)})`);
            cctx.fillStyle = vig;
            cctx.fillRect(0, 0, width, height);
          }

          this.bgCacheKey = cacheKey;
        }
      }
      if (this.bgCacheCanvas && this.bgCacheKey === cacheKey) {
        const dw = width * zoom;
        const dh = height * zoom;
        ctx.drawImage(this.bgCacheCanvas, (width - dw) / 2, (height - dh) / 2, dw, dh);
      }
    };

    const drawCoverVideo = (video: HTMLVideoElement) => {
      if (video.videoWidth <= 0 || video.videoHeight <= 0) return;
      const canvasRatio = width / height;
      const mediaRatio = video.videoWidth / video.videoHeight;
      let drawW = width;
      let drawH = height;
      if (mediaRatio > canvasRatio) {
        drawW = height * mediaRatio;
      } else {
        drawH = width / mediaRatio;
      }
      const padScale = zoom * (1 + (settings.bgBlur > 0 ? 0.05 : 0.01));
      drawW *= padScale;
      drawH *= padScale;
      ctx.drawImage(video, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
      const dimAlpha = clamp(1 - settings.bgBrightness, 0, 0.9);
      if (dimAlpha > 0.01) {
        ctx.fillStyle = `rgba(9, 9, 11, ${dimAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
    };

    const preset = BACKGROUND_PRESETS.find((p) => p.id === settings.bgPreset) || BACKGROUND_PRESETS[0];
    const usedCachedPhoto =
      (settings.bgType === 'image' && Boolean(state.bgImage && state.bgImage.complete)) ||
      (settings.bgType === 'preset' && preset.kind === 'photo' && Boolean(state.presetImages[preset.id]?.complete));

    if (settings.bgType === 'video' && state.bgVideo && state.bgVideo.readyState >= 2) {
      drawCoverVideo(state.bgVideo);
    } else if (settings.bgType === 'image' && state.bgImage && state.bgImage.complete) {
      renderCachedImage(state.bgImage, `custom:${state.bgImage.src}`);
    } else if (preset.kind === 'photo' && state.presetImages[preset.id]?.complete) {
      const img = state.presetImages[preset.id];
      renderCachedImage(img, `preset:${preset.id}`);
    } else {
      // Smooth animated dark gradient backdrop
      const grad = ctx.createLinearGradient(0, 0, width * 0.25, height);
      grad.addColorStop(0, preset.colors[0]);
      grad.addColorStop(1, preset.colors[1]);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      if (settings.bgAnimated) {
        const driftX = Math.sin(animTime * 0.22) * width * 0.14;
        const driftY = Math.cos(animTime * 0.18) * height * 0.1;
        const orb = ctx.createRadialGradient(
          width * 0.5 + driftX,
          height * 0.42 + driftY,
          width * 0.02,
          width * 0.5 + driftX,
          height * 0.42 + driftY,
          Math.max(width, height) * 0.58 * zoom
        );
        orb.addColorStop(0, rgba(settings.color1, 0.22 * settings.bgBrightness));
        orb.addColorStop(0.5, rgba(settings.color3, 0.14 * settings.bgBrightness));
        orb.addColorStop(1, 'rgba(9, 9, 11, 0)');
        ctx.fillStyle = orb;
        ctx.fillRect(0, 0, width, height);
      }

      const darkVeil = clamp(1 - settings.bgBrightness * 0.88, 0, 0.72);
      if (darkVeil > 0.02) {
        ctx.fillStyle = `rgba(9, 9, 11, ${darkVeil.toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
    }

    if (!usedCachedPhoto) {
      const scrim = ctx.createLinearGradient(0, 0, 0, height);
      scrim.addColorStop(0, 'rgba(9, 9, 11, 0.32)');
      scrim.addColorStop(0.48, 'rgba(9, 9, 11, 0.12)');
      scrim.addColorStop(1, 'rgba(9, 9, 11, 0.66)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.restore();
  }

  private updateAndDrawParticles(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    bass: number,
    treble: number,
    settings: VisualizerSettings,
    isHeroMode: boolean,
    types: ParticleType[],
    animTime: number
  ): void {
    const scale = Math.min(width, height) / 720;
    const speedMult = settings.particleSpeed * (1 + bass * (isHeroMode ? 2.4 : 1.15));
    const glowSprite = settings.glowIntensity > 0.15 ? this.getGlowSprite(settings.color1) : null;

    ctx.save();
    for (const kind of types) {
      const pool = this.particlePools[kind];
      if (!pool) continue;

      for (const p of pool) {
        p.life += dt * (kind === 'stars' ? 1.4 : 0.45);
        const col = samplePaletteColor(
          p.hueOffset,
          settings.colorScheme,
          settings.color1,
          settings.color2,
          settings.color3
        );

        if (kind === 'embers') {
          p.x += (p.vx + Math.sin(animTime * 1.4 + p.phase) * 0.008) * dt * speedMult * (isHeroMode ? 1.65 : 0.9);
          p.y += p.vy * dt * speedMult * (isHeroMode ? 1.9 : 1.0);
          if (p.y < -0.05 || p.x < -0.05 || p.x > 1.05) {
            p.x = Math.random();
            p.y = 1.04 + Math.random() * 0.04;
          }
          const px = p.x * width;
          const py = p.y * height;
          const flicker = 0.68 + 0.32 * Math.sin(p.life * 8 + p.phase);
          const r = p.size * scale * (isHeroMode ? 1.2 + bass * 0.95 : 0.95 + treble * 0.35);
          const alpha = clamp(p.alpha * flicker * (isHeroMode ? 0.9 : 0.62) * (0.65 + bass * 0.55), 0.06, 0.95);
          if (glowSprite) {
            const d = r * 4.8;
            ctx.globalAlpha = alpha * 0.72;
            ctx.drawImage(glowSprite, px - d / 2, py - d / 2, d, d);
          }
          ctx.globalAlpha = alpha;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(px, py, r * 0.85, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 'dust') {
          p.x += (p.vx + Math.sin(animTime * 0.6 + p.phase) * 0.004) * dt * speedMult;
          p.y += p.vy * dt * speedMult;
          if (p.x < -0.03) p.x = 1.03;
          if (p.x > 1.03) p.x = -0.03;
          if (p.y < -0.03) p.y = 1.03;
          if (p.y > 1.03) p.y = -0.03;
          const px = p.x * width;
          const py = p.y * height;
          const twinkle = 0.55 + 0.45 * Math.sin(p.life * 4 + p.phase);
          ctx.globalAlpha = clamp(p.alpha * twinkle * (0.7 + treble * 0.4), 0.05, 0.65);
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(px, py, p.size * scale * (isHeroMode ? 1.25 : 0.95), 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 'stars') {
          const px = p.x * width;
          const py = p.y * height;
          const twinkle = Math.pow(0.5 + 0.5 * Math.sin(p.life * 2.2 + p.phase), 1.7);
          const alpha = clamp(p.alpha * (0.28 + twinkle * 0.72) * (0.75 + treble * 0.45), 0.06, 0.95);
          const r = p.size * scale * (0.75 + twinkle * 0.55);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(px, py, r * 0.7, 0, Math.PI * 2);
          ctx.fill();
          if (twinkle > 0.62) {
            ctx.strokeStyle = rgba(col, alpha * 0.75);
            ctx.lineWidth = Math.max(0.8, 1.0 * scale);
            const arm = r * 2.6;
            ctx.beginPath();
            ctx.moveTo(px - arm, py);
            ctx.lineTo(px + arm, py);
            ctx.moveTo(px, py - arm);
            ctx.lineTo(px, py + arm);
            ctx.stroke();
          }
        } else if (kind === 'snow') {
          p.x += (p.vx + Math.sin(animTime * 1.15 + p.phase) * 0.018) * dt * speedMult;
          p.y += p.vy * dt * speedMult;
          if (p.y > 1.04) {
            p.y = -0.04;
            p.x = Math.random();
          }
          if (p.x < -0.04) p.x = 1.04;
          if (p.x > 1.04) p.x = -0.04;
          ctx.globalAlpha = clamp(p.alpha * (isHeroMode ? 0.92 : 0.72), 0.12, 0.92);
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.arc(p.x * width, p.y * height, p.size * scale, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 'bokeh') {
          p.x += p.vx * dt * speedMult * 0.65;
          p.y += p.vy * dt * speedMult * 0.65;
          if (p.x < -0.1) p.x = 1.1;
          if (p.x > 1.1) p.x = -0.1;
          if (p.y < -0.1) p.y = 1.1;
          if (p.y > 1.1) p.y = -0.1;
          const px = p.x * width;
          const py = p.y * height;
          const r = p.size * scale * (1 + bass * 0.22);
          const grad = ctx.createRadialGradient(px, py, r * 0.15, px, py, r);
          const alpha = clamp(p.alpha * (0.75 + bass * 0.65), 0.03, 0.24);
          grad.addColorStop(0, rgba(col, alpha * 0.5));
          grad.addColorStop(0.72, rgba(col, alpha));
          grad.addColorStop(1, rgba(col, 0));
          ctx.globalAlpha = 1;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 'rain') {
          p.x += p.vx * dt * speedMult * 1.15;
          p.y += p.vy * dt * speedMult * 1.15;
          if (p.y > 1.08 || p.x < -0.06) {
            p.x = Math.random() * 1.18;
            p.y = -0.06 - Math.random() * 0.12;
          }
          const px = p.x * width;
          const py = p.y * height;
          const len = p.size * scale * (1.2 + bass * 0.55);
          ctx.globalAlpha = clamp(p.alpha * (0.85 + bass * 0.35), 0.08, 0.45);
          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = Math.max(0.9, 1.15 * scale);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + len * 0.22, py - len);
          ctx.stroke();
        } else if (kind === 'fireflies') {
          p.x += (p.vx + Math.sin(animTime * 0.9 + p.phase) * 0.022) * dt * speedMult;
          p.y += (p.vy + Math.cos(animTime * 0.75 + p.phase * 1.3) * 0.018) * dt * speedMult;
          if (p.x < 0.02 || p.x > 0.98) p.vx *= -1;
          if (p.y < 0.05 || p.y > 0.92) p.vy *= -1;
          p.x = clamp(p.x, 0.02, 0.98);
          p.y = clamp(p.y, 0.05, 0.92);
          const pulse = Math.pow(0.5 + 0.5 * Math.sin(p.life * 3.2 + p.phase), 1.5);
          const alpha = clamp(p.alpha * (0.18 + pulse * 0.82), 0.06, 0.95);
          const r = p.size * scale * (0.9 + pulse * 0.55);
          const px = p.x * width;
          const py = p.y * height;
          if (glowSprite) {
            const d = r * 6.5;
            ctx.globalAlpha = alpha * 0.78;
            ctx.drawImage(glowSprite, px - d / 2, py - d / 2, d, d);
          }
          ctx.globalAlpha = alpha;
          ctx.fillStyle = '#fef9c3';
          ctx.beginPath();
          ctx.arc(px, py, r * 0.75, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 'petals') {
          p.x += (p.vx + Math.sin(animTime * 1.35 + p.phase) * 0.024) * dt * speedMult;
          p.y += p.vy * dt * speedMult;
          p.rot += p.rotSpeed * dt * (0.65 + speedMult * 0.35);
          if (p.y > 1.06 || p.x > 1.08) {
            p.x = Math.random() * 1.02 - 0.08;
            p.y = -0.05;
          }
          ctx.save();
          ctx.translate(p.x * width, p.y * height);
          ctx.rotate(p.rot);
          ctx.globalAlpha = clamp(p.alpha * (0.75 + treble * 0.35), 0.14, 0.76);
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * scale * 1.3, p.size * scale * 0.56, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  private drawParticleCore(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    bass: number,
    settings: VisualizerSettings,
    animTime: number
  ): void {
    const r = minDim * (0.14 + bass * 0.06);
    const halo = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 2.6);
    halo.addColorStop(0, rgba(settings.color2, 0.28 + bass * 0.2));
    halo.addColorStop(0.45, rgba(settings.color1, 0.18));
    halo.addColorStop(1, rgba(settings.color3, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Fine orbiting dust ring
    const ringCount = 64;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2 + animTime * 0.18;
      const dist = r * (0.95 + 0.18 * Math.sin(a * 4 + animTime * 1.8) + bass * 0.28);
      const x = cx + Math.cos(a) * dist;
      const y = cy + Math.sin(a) * dist;
      const col = samplePaletteColor(
        i / ringCount,
        settings.colorScheme,
        settings.color1,
        settings.color2,
        settings.color3
      );
      ctx.fillStyle = rgba(col, 0.68);
      ctx.beginPath();
      ctx.arc(x, y, 2 + bass * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawRadialSpectrum(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    freq: Uint8Array,
    settings: VisualizerSettings,
    bassScale: number,
    animTime: number
  ): void {
    const baseRadius = minDim * settings.radialRadius * bassScale;
    const count = clamp(Math.round(settings.barCount), 24, 128);
    const maxBarLen = minDim * 0.18;
    const lineWidth = Math.max(1.2, (settings.lineThickness * minDim) / 720);

    // Subtle soft atmospheric bloom behind ring
    if (settings.glowIntensity > 0.05) {
      const bloom = ctx.createRadialGradient(
        cx,
        cy,
        baseRadius * 0.65,
        cx,
        cy,
        baseRadius + maxBarLen * 0.85
      );
      bloom.addColorStop(0, rgba(settings.color1, 0.14 * settings.glowIntensity));
      bloom.addColorStop(0.55, rgba(settings.color2, 0.07 * settings.glowIntensity));
      bloom.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bloom;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius + maxBarLen * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    // Inner thin hairline circle
    ctx.beginPath();
    ctx.arc(cx, cy, baseRadius - 3, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(settings.color2, 0.28);
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Subtle outer guide ring
    ctx.beginPath();
    ctx.arc(cx, cy, baseRadius + 3, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(settings.color1, 0.16);
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.lineCap = 'round';

    const usableBins = Math.floor(freq.length * 0.72);
    const hasGlow = settings.glowIntensity > 0.08;
    for (let i = 0; i < count; i++) {
      // Symmetrical mirroring around the vertical axis (Trap Nation / slow ballad elegance)
      const half = count / 2;
      const mirrorIndex = i < half ? i : count - 1 - i;
      const normPos = mirrorIndex / Math.max(1, half - 1);
      const binIndex = Math.min(
        usableBins - 1,
        Math.floor(Math.pow(normPos, 1.35) * usableBins)
      );

      const rawVal = freq[binIndex] / 255;
      const weight =
        normPos < 0.28
          ? settings.bassSensitivity
          : normPos > 0.68
            ? settings.trebleSensitivity
            : (settings.bassSensitivity + settings.trebleSensitivity) * 0.5;
      const amp = Math.pow(clamp(rawVal * weight, 0, 1.15), 1.3);
      const len = Math.max(3, amp * maxBarLen);

      const angle = (i / count) * Math.PI * 2 - Math.PI / 2 + Math.sin(animTime * 0.2) * 0.04;
      const x1 = cx + Math.cos(angle) * baseRadius;
      const y1 = cy + Math.sin(angle) * baseRadius;
      const x2 = cx + Math.cos(angle) * (baseRadius + len);
      const y2 = cy + Math.sin(angle) * (baseRadius + len);

      const color = samplePaletteColor(
        normPos,
        settings.colorScheme,
        settings.color1,
        settings.color2,
        settings.color3
      );

      if (hasGlow) {
        ctx.lineWidth = lineWidth * (2.2 + settings.glowIntensity * 1.4);
        ctx.strokeStyle = rgba(color, 0.2 * settings.glowIntensity);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = rgba(color, 0.8 + amp * 0.2);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Tiny inner tip dot on stronger peaks
      if (amp > 0.22) {
        const innerX = cx + Math.cos(angle) * (baseRadius - 6 - amp * 10);
        const innerY = cy + Math.sin(angle) * (baseRadius - 6 - amp * 10);
        ctx.fillStyle = rgba(color, 0.45 * amp);
        ctx.beginPath();
        ctx.arc(innerX, innerY, Math.max(1, lineWidth * 0.42), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawLinearBars(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    centerY: number,
    freq: Uint8Array,
    settings: VisualizerSettings,
    scaleFactor: number
  ): void {
    const count = clamp(Math.round(settings.barCount), 20, 120);
    const isVertical = settings.barOrientation === 'vertical';
    const usableBins = Math.floor(freq.length * 0.78);
    const hasGlow = settings.glowIntensity > 0.08;

    if (!isVertical) {
      const totalW = width * 0.78;
      const startX = (width - totalW) / 2;
      const step = totalW / count;
      const barW = Math.max(2, step * 0.62);
      const maxH = height * (settings.mirrorBars ? 0.19 : 0.34);

      for (let i = 0; i < count; i++) {
        const half = count / 2;
        const mirrorIdx = settings.mirrorBars
          ? Math.abs(i - half) / half
          : i / Math.max(1, count - 1);
        const binIndex = Math.min(usableBins - 1, Math.floor(mirrorIdx * usableBins));
        const val = freq[binIndex] / 255;
        const weight = mirrorIdx < 0.3 ? settings.bassSensitivity : settings.trebleSensitivity;
        const amp = Math.pow(clamp(val * weight, 0, 1.1), 1.25);
        const barH = Math.max(3, amp * maxH);
        const x = startX + i * step + (step - barW) / 2;

        const color = samplePaletteColor(
          i / Math.max(1, count - 1),
          settings.colorScheme,
          settings.color1,
          settings.color2,
          settings.color3
        );

        const radius = Math.min(barW / 2, 4 * scaleFactor);
        if (settings.mirrorBars) {
          if (hasGlow) {
            ctx.fillStyle = rgba(color, 0.18 * settings.glowIntensity);
            this.roundRect(ctx, x - 3, centerY - barH - 3, barW + 6, barH * 2 + 6, radius + 2);
            ctx.fill();
          }
          ctx.fillStyle = color;
          this.roundRect(ctx, x, centerY - barH, barW, barH * 2, radius);
          ctx.fill();
        } else {
          if (hasGlow) {
            ctx.fillStyle = rgba(color, 0.18 * settings.glowIntensity);
            this.roundRect(ctx, x - 3, centerY + maxH * 0.45 - barH - 3, barW + 6, barH + 6, radius + 2);
            ctx.fill();
          }
          ctx.fillStyle = color;
          this.roundRect(ctx, x, centerY + maxH * 0.45 - barH, barW, barH, radius);
          ctx.fill();
          ctx.fillStyle = rgba(color, 0.22);
          this.roundRect(ctx, x, centerY + maxH * 0.48, barW, barH * 0.32, radius);
          ctx.fill();
        }
      }
    } else {
      const totalH = height * 0.56;
      const startY = centerY - totalH / 2;
      const step = totalH / count;
      const barH = Math.max(2, step * 0.6);
      const maxW = width * 0.26;
      const cx = width * 0.5;

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const binIndex = Math.min(usableBins - 1, Math.floor(t * usableBins));
        const amp = Math.pow(clamp((freq[binIndex] / 255) * settings.bassSensitivity, 0, 1.1), 1.25);
        const w = Math.max(4, amp * maxW);
        const y = startY + i * step + (step - barH) / 2;
        const color = samplePaletteColor(
          t,
          settings.colorScheme,
          settings.color1,
          settings.color2,
          settings.color3
        );
        ctx.fillStyle = color;
        if (settings.mirrorBars) {
          this.roundRect(ctx, cx - w, y, w * 2, barH, 3);
        } else {
          this.roundRect(ctx, cx - maxW * 0.3, y, w, barH, 3);
        }
        ctx.fill();
      }
    }
  }

  private drawDualWave(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    centerY: number,
    timeData: Uint8Array,
    freq: Uint8Array,
    settings: VisualizerSettings,
    scaleFactor: number,
    animTime: number
  ): void {
    const bass = computeBassEnergy(freq, settings.bassSensitivity);
    const ampScale = height * (0.14 + bass * 0.08);
    const lineWidth = Math.max(1.8, settings.lineThickness * scaleFactor);
    const padX = width * 0.06;
    const spanW = width - padX * 2;
    const samples = Math.min(180, timeData.length);

    const drawRibbon = (phase: number, invert: number, alpha: number, colorOffset: number) => {
      const grad = ctx.createLinearGradient(padX, 0, padX + spanW, 0);
      grad.addColorStop(
        0,
        rgba(
          samplePaletteColor(colorOffset, settings.colorScheme, settings.color1, settings.color2, settings.color3),
          0.1
        )
      );
      grad.addColorStop(
        0.5,
        rgba(
          samplePaletteColor(0.5, settings.colorScheme, settings.color1, settings.color2, settings.color3),
          alpha
        )
      );
      grad.addColorStop(
        1,
        rgba(
          samplePaletteColor(1 - colorOffset, settings.colorScheme, settings.color1, settings.color2, settings.color3),
          0.1
        )
      );

      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const idx = Math.floor(u * (timeData.length - 1));
        const raw = (timeData[idx] - 128) / 128;
        const windowEnv = Math.sin(u * Math.PI);
        const harmonic = Math.sin(u * Math.PI * 5 + animTime * 1.4 + phase) * 0.25 * (0.35 + bass);
        const y = centerY + (raw * 1.45 + harmonic) * invert * ampScale * windowEnv;
        const x = padX + u * spanW;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      if (settings.glowIntensity > 0.08) {
        ctx.strokeStyle = rgba(invert > 0 ? settings.color1 : settings.color2, 0.2 * settings.glowIntensity);
        ctx.lineWidth = lineWidth * 3.2;
        ctx.stroke();
      }
      ctx.strokeStyle = grad;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    };

    // Subtle baseline hairline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, centerY);
    ctx.lineTo(padX + spanW, centerY);
    ctx.stroke();

    drawRibbon(0, 1, 0.92, 0);
    drawRibbon(Math.PI * 0.65, -0.85, 0.72, 0.15);
  }

  private drawVinylDisc(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    freq: Uint8Array,
    settings: VisualizerSettings,
    bassScale: number,
    angle: number,
    logoImage: HTMLImageElement | null
  ): void {
    const discR = minDim * 0.24 * bassScale;
    const usableBins = Math.floor(freq.length * 0.7);

    // Glowing ring around vinyl (layered stroke instead of slow shadowBlur)
    const ringCount = 64;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= ringCount; i++) {
      const idx = Math.floor(((i % ringCount) / ringCount) * usableBins);
      const amp = (freq[idx] / 255) * settings.bassSensitivity;
      const a = (i / ringCount) * Math.PI * 2 - Math.PI / 2;
      const r = discR + 12 + amp * minDim * 0.065;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    if (settings.glowIntensity > 0.08) {
      ctx.strokeStyle = rgba(settings.color1, 0.24 * settings.glowIntensity);
      ctx.lineWidth = 8;
      ctx.stroke();
    }
    ctx.strokeStyle = rgba(settings.color1, 0.72);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Rotating vinyl platter
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Disc base
    const baseGrad = ctx.createRadialGradient(0, 0, discR * 0.2, 0, 0, discR);
    baseGrad.addColorStop(0, '#18181b');
    baseGrad.addColorStop(0.55, '#09090b');
    baseGrad.addColorStop(1, '#111114');
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    ctx.arc(0, 0, discR, 0, Math.PI * 2);
    ctx.fill();

    // Vinyl grooves
    for (let r = discR * 0.42; r < discR * 0.96; r += Math.max(3, discR * 0.032)) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Specular sheen wedges
    ctx.fillStyle = rgba(settings.color2, 0.06);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, discR * 0.97, -0.45, 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, discR * 0.97, Math.PI - 0.45, Math.PI + 0.15);
    ctx.closePath();
    ctx.fill();

    // Center label
    const labelR = discR * 0.36;
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, labelR, 0, Math.PI * 2);
    ctx.clip();
    if (logoImage && logoImage.complete && settings.logoPosition === 'center') {
      ctx.drawImage(logoImage, -labelR, -labelR, labelR * 2, labelR * 2);
    } else {
      const lblGrad = ctx.createLinearGradient(-labelR, -labelR, labelR, labelR);
      lblGrad.addColorStop(0, settings.color1);
      lblGrad.addColorStop(1, settings.color3);
      ctx.fillStyle = lblGrad;
      ctx.fillRect(-labelR, -labelR, labelR * 2, labelR * 2);
    }
    ctx.restore();

    // Gold label rim
    ctx.strokeStyle = rgba(settings.color2, 0.45);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, labelR, 0, Math.PI * 2);
    ctx.stroke();

    // Spindle hole
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(4, discR * 0.045), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawOrbitRings(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    freq: Uint8Array,
    settings: VisualizerSettings,
    bassScale: number,
    animTime: number
  ): void {
    const baseR = minDim * settings.radialRadius * bassScale;
    const usableBins = Math.floor(freq.length * 0.7);
    const hasGlow = settings.glowIntensity > 0.08;
    const lineW = Math.max(1.2, (settings.lineThickness * minDim) / 720);

    // 3 reactive concentric orbital rings
    for (let ring = 0; ring < 3; ring++) {
      const ringR = baseR * (0.94 + ring * 0.34);
      const speed = (ring % 2 === 0 ? 1 : -1) * (0.28 + ring * 0.14);
      const points = 64;
      const color = samplePaletteColor(
        ring / 2,
        settings.colorScheme,
        settings.color1,
        settings.color2,
        settings.color3
      );

      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const u = (i % points) / points;
        const binIdx = Math.min(usableBins - 1, Math.floor(u * usableBins * (0.45 + ring * 0.25)));
        const amp = (freq[binIdx] / 255) * (ring === 0 ? settings.bassSensitivity : settings.trebleSensitivity);
        const angle = u * Math.PI * 2 + animTime * speed;
        const wobble = Math.sin(u * Math.PI * 6 + animTime * (1.2 + ring)) * (6 + ring * 3);
        const r = ringR + wobble + amp * minDim * (0.045 - ring * 0.008);
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();

      if (hasGlow) {
        ctx.strokeStyle = rgba(color, 0.22 * settings.glowIntensity);
        ctx.lineWidth = lineW * 3.2;
        ctx.stroke();
      }
      ctx.strokeStyle = rgba(color, 0.85 - ring * 0.18);
      ctx.lineWidth = lineW * (1.05 - ring * 0.18);
      ctx.stroke();

      // Orbiting satellite dots
      const satCount = 4 + ring * 2;
      for (let s = 0; s < satCount; s++) {
        const a = (s / satCount) * Math.PI * 2 + animTime * speed * 1.45;
        const binIdx = Math.min(usableBins - 1, Math.floor((s / satCount) * usableBins * 0.6));
        const satAmp = freq[binIdx] / 255;
        const r = ringR + satAmp * minDim * 0.04;
        const sx = cx + Math.cos(a) * r;
        const sy = cy + Math.sin(a) * r;
        ctx.fillStyle = rgba(color, 0.9);
        ctx.beginPath();
        ctx.arc(sx, sy, (2.6 + satAmp * 3.8) * (minDim / 720), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawAuroraHorizon(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    centerY: number,
    freq: Uint8Array,
    settings: VisualizerSettings,
    bass: number,
    animTime: number
  ): void {
    const padX = width * 0.04;
    const spanW = width - padX * 2;
    const segments = clamp(Math.round(settings.barCount), 36, 120);
    const maxAmp = height * (0.2 + bass * 0.06);
    const usableBins = Math.floor(freq.length * 0.72);

    // 3 silky layered translucent ribbon fills
    for (let layer = 2; layer >= 0; layer--) {
      const color = samplePaletteColor(
        layer / 2,
        settings.colorScheme,
        settings.color1,
        settings.color2,
        settings.color3
      );
      const grad = ctx.createLinearGradient(0, centerY - maxAmp, 0, centerY + maxAmp * 0.16);
      grad.addColorStop(0, rgba(color, 0.42 - layer * 0.08));
      grad.addColorStop(0.65, rgba(color, 0.14));
      grad.addColorStop(1, rgba(color, 0));

      ctx.beginPath();
      ctx.moveTo(padX, centerY + maxAmp * 0.16);
      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        const mirror = Math.abs(u - 0.5) * 2;
        const binIdx = Math.min(usableBins - 1, Math.floor((1 - mirror * 0.85) * usableBins));
        const val = freq[binIdx] / 255;
        const env = Math.sin(u * Math.PI);
        const drift = Math.sin(u * Math.PI * (3 + layer) + animTime * (0.85 + layer * 0.35)) * 18;
        const y =
          centerY +
          maxAmp * 0.16 -
          (val * maxAmp * (0.95 - layer * 0.18) * settings.bassSensitivity + drift) * env;
        ctx.lineTo(padX + u * spanW, y);
      }
      ctx.lineTo(padX + spanW, centerY + maxAmp * 0.16);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Thin luminous crest stroke
      ctx.beginPath();
      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        const mirror = Math.abs(u - 0.5) * 2;
        const binIdx = Math.min(usableBins - 1, Math.floor((1 - mirror * 0.85) * usableBins));
        const val = freq[binIdx] / 255;
        const env = Math.sin(u * Math.PI);
        const drift = Math.sin(u * Math.PI * (3 + layer) + animTime * (0.85 + layer * 0.35)) * 18;
        const y =
          centerY +
          maxAmp * 0.16 -
          (val * maxAmp * (0.95 - layer * 0.18) * settings.bassSensitivity + drift) * env;
        if (i === 0) ctx.moveTo(padX + u * spanW, y);
        else ctx.lineTo(padX + u * spanW, y);
      }
      ctx.strokeStyle = rgba(color, 0.72 - layer * 0.14);
      ctx.lineWidth = Math.max(1.2, settings.lineThickness * 0.75);
      ctx.stroke();
    }

    // Soft horizon reflection line
    ctx.strokeStyle = rgba(settings.color2, 0.2);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, centerY + maxAmp * 0.16);
    ctx.lineTo(padX + spanW, centerY + maxAmp * 0.16);
    ctx.stroke();
  }

  private drawStarburstRays(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    freq: Uint8Array,
    settings: VisualizerSettings,
    bassScale: number,
    animTime: number
  ): void {
    const innerR = minDim * (settings.radialRadius * 0.72) * bassScale;
    const count = clamp(Math.round(settings.barCount), 32, 128);
    const maxLen = minDim * 0.27;
    const usableBins = Math.floor(freq.length * 0.74);
    const hasGlow = settings.glowIntensity > 0.08;

    // Warm radiant core behind starburst
    const halo = ctx.createRadialGradient(cx, cy, innerR * 0.4, cx, cy, innerR + maxLen * 0.85);
    halo.addColorStop(0, rgba(settings.color2, 0.22 * settings.glowIntensity + 0.06));
    halo.addColorStop(0.45, rgba(settings.color1, 0.14 * settings.glowIntensity));
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR + maxLen * 0.85, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < count; i++) {
      const half = count / 2;
      const mirrorIdx = i < half ? i : count - 1 - i;
      const u = mirrorIdx / Math.max(1, half - 1);
      const binIdx = Math.min(usableBins - 1, Math.floor(Math.pow(u, 1.25) * usableBins));
      const amp = Math.pow(clamp((freq[binIdx] / 255) * settings.bassSensitivity, 0, 1.2), 1.35);
      const alternate = i % 2 === 0 ? 1 : 0.62;
      const rayLen = Math.max(8, amp * maxLen * alternate + 6);
      const angle = (i / count) * Math.PI * 2 - Math.PI / 2 + animTime * 0.08;
      const spread = (Math.PI / count) * 0.58;

      const xBaseL = cx + Math.cos(angle - spread) * innerR;
      const yBaseL = cy + Math.sin(angle - spread) * innerR;
      const xBaseR = cx + Math.cos(angle + spread) * innerR;
      const yBaseR = cy + Math.sin(angle + spread) * innerR;
      const xTip = cx + Math.cos(angle) * (innerR + rayLen);
      const yTip = cy + Math.sin(angle) * (innerR + rayLen);

      const color = samplePaletteColor(
        u,
        settings.colorScheme,
        settings.color1,
        settings.color2,
        settings.color3
      );

      ctx.beginPath();
      ctx.moveTo(xBaseL, yBaseL);
      ctx.lineTo(xTip, yTip);
      ctx.lineTo(xBaseR, yBaseR);
      ctx.closePath();

      if (hasGlow && i % 2 === 0) {
        ctx.fillStyle = rgba(color, 0.2 * settings.glowIntensity);
        ctx.fill();
      }
      ctx.fillStyle = rgba(color, 0.55 + amp * 0.42);
      ctx.fill();
    }
  }

  private drawBassTunnel(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    width: number,
    height: number,
    minDim: number,
    freq: Uint8Array,
    settings: VisualizerSettings,
    bass: number,
    animTime: number
  ): void {
    const ringTotal = 10;
    const sides = 6;
    const maxR = Math.hypot(width, height) * 0.52;
    const lineW = Math.max(1.4, (settings.lineThickness * minDim) / 720);
    const hasGlow = settings.glowIntensity > 0.08;

    for (let i = 0; i < ringTotal; i++) {
      const progress = (i / ringTotal + animTime * (0.2 + bass * 0.35)) % 1;
      const radius = Math.pow(progress, 2.05) * maxR + minDim * 0.035;
      const rot = animTime * 0.25 + progress * 0.85;
      const binIdx = Math.min(freq.length - 1, i * 4);
      const energy = (freq[binIdx] / 255) * settings.bassSensitivity;
      const alpha = Math.sin(progress * Math.PI) * (0.45 + energy * 0.5);

      const color = samplePaletteColor(
        progress,
        settings.colorScheme,
        settings.color1,
        settings.color2,
        settings.color3
      );

      ctx.beginPath();
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * Math.PI * 2 + rot;
        const r = radius * (1 + energy * 0.08);
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();

      if (hasGlow) {
        ctx.strokeStyle = rgba(color, alpha * 0.28 * settings.glowIntensity);
        ctx.lineWidth = lineW * (3.2 + progress * 3);
        ctx.stroke();
      }
      ctx.strokeStyle = rgba(color, alpha);
      ctx.lineWidth = lineW * (0.8 + progress * 1.4);
      ctx.stroke();
    }
  }

  private drawWaveBarHybrid(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    centerY: number,
    timeData: Uint8Array,
    freq: Uint8Array,
    settings: VisualizerSettings,
    scaleFactor: number,
    animTime: number
  ): void {
    const padX = width * 0.07;
    const spanW = width - padX * 2;
    const count = clamp(Math.round(settings.barCount), 24, 96);
    const usableBins = Math.floor(freq.length * 0.72);
    const step = spanW / count;
    const barW = Math.max(2, step * 0.54);
    const maxBarH = height * 0.17;
    const baseY = centerY + height * 0.08;

    // Lower soft spectrum bars
    for (let i = 0; i < count; i++) {
      const half = count / 2;
      const mirror = Math.abs(i - half) / half;
      const binIdx = Math.min(usableBins - 1, Math.floor(mirror * usableBins));
      const amp = Math.pow(clamp((freq[binIdx] / 255) * settings.bassSensitivity, 0, 1.15), 1.3);
      const bh = Math.max(3, amp * maxBarH);
      const x = padX + i * step + (step - barW) / 2;
      const color = samplePaletteColor(
        i / Math.max(1, count - 1),
        settings.colorScheme,
        settings.color1,
        settings.color2,
        settings.color3
      );
      ctx.fillStyle = rgba(color, 0.78);
      this.roundRect(ctx, x, baseY - bh, barW, bh, Math.min(barW / 2, 4 * scaleFactor));
      ctx.fill();

      ctx.fillStyle = rgba(color, 0.22);
      this.roundRect(ctx, x, baseY + 3, barW, bh * 0.28, Math.min(barW / 2, 3 * scaleFactor));
      ctx.fill();
    }

    // Upper crisp oscilloscope ribbon
    const samples = Math.min(160, timeData.length);
    const waveCenterY = centerY - height * 0.1;
    const ampScale = height * 0.1;
    const lineW = Math.max(1.6, settings.lineThickness * scaleFactor);

    const grad = ctx.createLinearGradient(padX, 0, padX + spanW, 0);
    grad.addColorStop(0, rgba(settings.color1, 0.25));
    grad.addColorStop(0.5, rgba(settings.color2, 0.95));
    grad.addColorStop(1, rgba(settings.color3, 0.35));

    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const idx = Math.floor(u * (timeData.length - 1));
      const raw = (timeData[idx] - 128) / 128;
      const env = Math.sin(u * Math.PI);
      const wave = Math.sin(u * Math.PI * 5 + animTime * 1.9) * 0.22;
      const y = waveCenterY + (raw * 1.55 + wave) * ampScale * env;
      const x = padX + u * spanW;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    if (settings.glowIntensity > 0.08) {
      ctx.strokeStyle = rgba(settings.color1, 0.22 * settings.glowIntensity);
      ctx.lineWidth = lineW * 3.0;
      ctx.stroke();
    }
    ctx.strokeStyle = grad;
    ctx.lineWidth = lineW;
    ctx.stroke();
  }

  private drawDefaultCenterEmblem(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    settings: VisualizerSettings,
    bassScale: number,
    bass: number
  ): void {
    const r = minDim * (settings.radialRadius - 0.025) * bassScale;
    if (r < 24) return;

    ctx.save();
    if (settings.logoGlow) {
      const glowR = r * (1.28 + bass * 0.18);
      const glowGrad = ctx.createRadialGradient(cx, cy, r * 0.75, cx, cy, glowR);
      glowGrad.addColorStop(0, rgba(settings.logoGlowColor, 0.28 + bass * 0.15));
      glowGrad.addColorStop(1, rgba(settings.logoGlowColor, 0));
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(9, 9, 11, 0.42)';
    ctx.fill();
    ctx.strokeStyle = rgba(settings.logoGlowColor, 0.48);
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Minimalist geometric sound mark inside the circle
    const barHeights = [0.24, 0.46, 0.72, 0.54, 0.3];
    const barW = Math.max(2.5, r * 0.055);
    const gap = barW * 1.45;
    const totalW = barHeights.length * barW + (barHeights.length - 1) * gap;
    ctx.fillStyle = rgba(settings.color2, 0.82);
    barHeights.forEach((h, i) => {
      const animated = h * (0.78 + bass * 0.42);
      const bh = r * 0.62 * animated;
      const bx = cx - totalW / 2 + i * (barW + gap);
      this.roundRect(ctx, bx, cy - bh / 2, barW, bh, barW / 2);
      ctx.fill();
    });
    ctx.restore();
  }

  private drawLogo(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    width: number,
    height: number,
    centerX: number,
    centerY: number,
    minDim: number,
    settings: VisualizerSettings,
    scaleFactor: number,
    pulse: number
  ): void {
    if (!img.complete || img.naturalWidth === 0) return;

    const size = settings.logoSize * scaleFactor * pulse * (minDim / 720 > 1 ? 1.15 : 1);
    const margin = Math.max(24, minDim * 0.05);
    let lx = centerX;
    let ly = centerY;

    if (settings.logoPosition === 'top-left') {
      lx = margin + size / 2;
      ly = margin + size / 2;
    } else if (settings.logoPosition === 'top-right') {
      lx = width - margin - size / 2;
      ly = margin + size / 2;
    } else if (settings.logoPosition === 'bottom-right') {
      lx = width - margin - size / 2;
      ly = height - margin - size / 2;
    }

    ctx.save();
    if (settings.logoGlow) {
      const glowGrad = ctx.createRadialGradient(lx, ly, size * 0.35, lx, ly, size * 0.78);
      glowGrad.addColorStop(0, rgba(settings.logoGlowColor, 0.35));
      glowGrad.addColorStop(1, rgba(settings.logoGlowColor, 0));
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(lx, ly, size * 0.78, 0, Math.PI * 2);
      ctx.fill();
    }

    if (settings.logoShape === 'circle') {
      ctx.beginPath();
      ctx.arc(lx, ly, size / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, lx - size / 2, ly - size / 2, size, size);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, size / 2, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(settings.logoGlow ? settings.logoGlowColor : settings.color2, 0.55);
      ctx.lineWidth = Math.max(1.2, 1.5 * scaleFactor);
      ctx.stroke();
      ctx.restore();
    } else if (settings.logoShape === 'square') {
      const r = Math.min(14 * scaleFactor, size * 0.16);
      this.roundRect(ctx, lx - size / 2, ly - size / 2, size, size, r);
      ctx.clip();
      ctx.drawImage(img, lx - size / 2, ly - size / 2, size, size);
      ctx.restore();
    } else {
      const ratio = img.naturalWidth / img.naturalHeight;
      const drawW = ratio >= 1 ? size : size * ratio;
      const drawH = ratio >= 1 ? size / ratio : size;
      ctx.drawImage(img, lx - drawW / 2, ly - drawH / 2, drawW, drawH);
      ctx.restore();
    }
  }

  private drawMetadata(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    centerY: number,
    minDim: number,
    settings: VisualizerSettings,
    scaleFactor: number
  ): void {
    const title = settings.songTitle.trim();
    const artist = settings.artistName.trim();
    const watermark = settings.watermark.trim();
    const titleFont = FONT_FAMILY_MAP[settings.titleFont];
    const artistFont = FONT_FAMILY_MAP[settings.artistFont];

    const titlePx = Math.round(30 * settings.titleSize * scaleFactor);
    const artistPx = Math.round(14 * Math.max(0.85, settings.titleSize * 0.9) * scaleFactor);

    let blockY = height * 0.78;
    if (settings.textPosition === 'top') {
      blockY = Math.max(titlePx + 24, height * 0.11);
    } else if (settings.textPosition === 'center') {
      blockY =
        centerY +
        (settings.mode === 'radial' ||
        settings.mode === 'vinyl' ||
        settings.mode === 'orbit' ||
        settings.mode === 'starburst'
          ? minDim * 0.31
          : 0);
    } else if (settings.textPosition === 'lower-third') {
      blockY = height * 0.74;
    } else {
      blockY = settings.showLyrics && settings.lyricPosition === 'bottom' ? height * 0.755 : height * 0.82;
    }

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (title) {
      const titleItalic = isItalicFont(settings.titleFont) ? 'italic ' : '';
      ctx.font = `${titleItalic}500 ${titlePx}px ${titleFont}`;
      if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${settings.titleTracking}em`;
      }
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillText(title, width * 0.5, blockY + 1.5 * scaleFactor, width * 0.86);
      ctx.fillStyle = settings.titleColor;
      ctx.fillText(title, width * 0.5, blockY, width * 0.86);
    }

    if (artist) {
      const artistItalic = isItalicFont(settings.artistFont) ? 'italic ' : '';
      ctx.font = `${artistItalic}300 ${artistPx}px ${artistFont}`;
      if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0.2em';
      }
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillText(artist.toUpperCase(), width * 0.5, blockY + titlePx * 0.96 + 1 * scaleFactor, width * 0.8);
      ctx.fillStyle = rgba(settings.titleColor, 0.76);
      ctx.fillText(artist.toUpperCase(), width * 0.5, blockY + titlePx * 0.96, width * 0.8);
    }

    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
    }

    if (watermark) {
      ctx.textAlign = 'left';
      ctx.font = `400 ${Math.max(10, Math.round(11 * scaleFactor))}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = 'rgba(244, 244, 245, 0.38)';
      ctx.shadowBlur = 0;
      ctx.fillText(watermark, Math.max(22, width * 0.03), Math.max(22, height * 0.045));
    }

    ctx.restore();
  }

  private drawLyrics(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    lyrics: LyricLine[],
    timeSeconds: number,
    settings: VisualizerSettings,
    scaleFactor: number,
    vocalEnergy: number
  ): void {
    const leadOffsetSec = (settings.lyricTimingOffsetMs ?? 60) / 1000;
    const effectiveTime = Math.max(0, timeSeconds + leadOffsetSec);
    const anim = settings.lyricAnimation;
    const isKaraoke = anim === 'karaoke';

    let y = height * 0.885;
    if (settings.lyricPosition === 'top') y = height * 0.12;
    if (settings.lyricPosition === 'center') y = height * 0.52;

    const baseFontPx = Math.round(settings.lyricSize * scaleFactor);
    const fontFamily = FONT_FAMILY_MAP[settings.lyricFont];
    const isItalic = isItalicFont(settings.lyricFont);
    const maxW = width * 0.86;
    const fontWeight = isKaraoke ? '700' : '500';
    const buildFont = (px: number, weight = fontWeight) =>
      `${isItalic ? 'italic ' : ''}${weight} ${px}px ${fontFamily}`;

    const drawNextLinePreview = (previewLine: LyricLine | undefined, alpha: number) => {
      if (!settings.lyricShowNextLine || !previewLine || alpha <= 0.02) return;
      const previewPx = Math.max(11, Math.round(baseFontPx * 0.72));
      const previewOffsetY =
        settings.lyricPosition === 'top' ? baseFontPx * 1.18 : baseFontPx * 1.15;
      ctx.save();
      ctx.translate(width * 0.5, y + previewOffsetY);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = buildFont(previewPx, '400');
      ctx.globalAlpha = clamp(alpha, 0, 0.55);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillText(previewLine.text, 0, 1.2 * scaleFactor, maxW * 0.92);
      ctx.fillStyle = rgba(settings.lyricColor, 0.78);
      ctx.fillText(previewLine.text, 0, 0, maxW * 0.92);
      ctx.restore();
    };

    const activeIdx = findActiveLyricIndex(lyrics, effectiveTime);

    // Pre-roll cue before the first lyric line starts so the singer is ready on word #1
    if (activeIdx < 0) {
      const firstLine = lyrics[0];
      if (isKaraoke && firstLine && firstLine.time - effectiveTime <= 1.25 && firstLine.time > effectiveTime) {
        const cueAlpha = clamp((1.25 - (firstLine.time - effectiveTime)) / 0.55, 0, 0.65);
        ctx.save();
        ctx.translate(width * 0.5, y);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = buildFont(baseFontPx);
        ctx.globalAlpha = cueAlpha;
        ctx.lineWidth = Math.max(2, 3.2 * scaleFactor);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.strokeText(firstLine.text, 0, 0, maxW);
        ctx.fillStyle = rgba(settings.lyricColor, 0.58);
        ctx.fillText(firstLine.text, 0, 0, maxW);
        ctx.restore();
        drawNextLinePreview(lyrics[1], cueAlpha * 0.5);
      }
      return;
    }

    const line = lyrics[activeIdx];
    const progress = getLyricTransitionProgress(lyrics, activeIdx, effectiveTime, anim);
    if (progress.opacity <= 0.01) return;

    const wordProg = getLyricWordProgress(lyrics, activeIdx, effectiveTime);
    const vocalBoost = settings.lyricVocalSync ? vocalEnergy : 0;

    // Fit font size dynamically so word-level horizontal measurement never clips or drifts
    ctx.save();
    ctx.font = buildFont(baseFontPx);
    const rawFullW = ctx.measureText(line.text).width;
    const fitRatio = rawFullW > maxW ? clamp(maxW / rawFullW, 0.56, 1) : 1;
    const fontPx = Math.max(12, Math.round(baseFontPx * fitRatio));
    ctx.restore();

    let offsetX = 0;
    let offsetY = 0;
    let textScale = 1;
    let alpha = progress.opacity;

    if (anim === 'slideUp') {
      const t = clamp(progress.elapsed / 0.24, 0, 1);
      offsetY = (1 - Math.pow(t, 0.45)) * 16 * scaleFactor;
      alpha = clamp(progress.opacity * 1.1, 0, 1);
    } else if (anim === 'slideLeft') {
      const t = clamp(progress.elapsed / 0.24, 0, 1);
      offsetX = (1 - Math.pow(t, 0.42)) * 30 * scaleFactor;
    } else if (anim === 'bounce') {
      const t = clamp(progress.elapsed / 0.26, 0, 1);
      if (t < 1) {
        const overshoot = Math.sin(t * Math.PI * 1.3) * Math.pow(1 - t, 1.35) * 0.16;
        textScale = 0.88 + 0.12 * t + overshoot;
      }
      textScale += vocalBoost * 0.035;
    } else if (anim === 'zoomIn') {
      const t = clamp(progress.elapsed / 0.28, 0, 1);
      textScale = 0.9 + Math.pow(t, 0.48) * 0.1 + vocalBoost * 0.025;
      if (progress.remaining < 0.16) {
        textScale += (0.16 - progress.remaining) * 0.12;
      }
    } else if (anim === 'blurReveal') {
      const t = clamp(progress.elapsed / 0.26, 0, 1);
      offsetY = (1 - t) * 6 * scaleFactor;
      alpha = progress.opacity * (0.55 + 0.45 * t);
    }

    // Measure exact per-word horizontal layout (pixel-accurate karaoke positioning)
    ctx.save();
    ctx.font = buildFont(fontPx);
    const spaceW = ctx.measureText(' ').width;
    const wordWidths = wordProg.words.map((w) => ctx.measureText(w.text).width);
    const totalMeasuredW =
      wordWidths.reduce((acc, w) => acc + w, 0) +
      Math.max(0, wordProg.words.length - 1) * spaceW;
    const wordPositionsX: number[] = [];
    let cursorX = -totalMeasuredW / 2;
    for (let i = 0; i < wordWidths.length; i++) {
      wordPositionsX.push(cursorX);
      cursorX += wordWidths[i] + spaceW;
    }
    ctx.restore();

    ctx.save();
    ctx.translate(width * 0.5 + offsetX, y + offsetY);
    if (textScale !== 1) {
      ctx.scale(textScale, textScale);
    }
    ctx.textBaseline = 'middle';
    ctx.font = buildFont(fontPx);
    ctx.globalAlpha = alpha;

    // ---------------------------------------------------------
    // MODE 1: TRUE STUDIO WORD-BY-WORD KARAOKE
    // ---------------------------------------------------------
    if (isKaraoke && wordProg.words.length > 0) {
      ctx.textAlign = 'left';
      for (let i = 0; i < wordProg.words.length; i++) {
        const w = wordProg.words[i];
        const wx = wordPositionsX[i];
        const ww = wordWidths[i];
        const isPast = i < wordProg.activeWordIndex;
        const isCurrent = i === wordProg.activeWordIndex;
        const isDone = isCurrent && wordProg.activeWordProgress >= 0.995;

        ctx.save();
        let wordLift = 0;
        let wordScale = 1;
        if (isCurrent && !isDone) {
          wordLift = -(1.5 + vocalBoost * 3.8) * scaleFactor;
          wordScale = 1.035 + vocalBoost * 0.045;
        }
        const wordCenterX = wx + ww / 2;
        ctx.translate(wordCenterX, wordLift);
        if (wordScale !== 1) {
          ctx.scale(wordScale, wordScale);
        }
        const drawX = -ww / 2;

        // Crisp dark outline behind every word so karaoke reads cleanly on bright or dark video
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2.2, 3.6 * scaleFactor);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.strokeText(w.text, drawX, 0);

        if (isPast || isDone) {
          // Fully sung word — vivid primary color with subtle warm sheen
          ctx.lineWidth = Math.max(1.8, 3.0 * scaleFactor);
          ctx.strokeStyle = rgba(settings.color1, 0.34 * alpha);
          ctx.strokeText(w.text, drawX, 0);
          ctx.fillStyle = settings.color1;
          ctx.fillText(w.text, drawX, 0);
          ctx.fillStyle = rgba('#ffffff', 0.24);
          ctx.fillText(w.text, drawX, 0);
        } else if (isCurrent) {
          // Unsung base portion of the active word
          ctx.fillStyle = rgba(settings.lyricColor, 0.56);
          ctx.fillText(w.text, drawX, 0);

          // Exact pixel left-to-right sweep clip across the currently sung word
          const clipW = clamp(wordProg.activeWordProgress, 0, 1) * ww;
          if (clipW > 0.4) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(drawX - 4, -fontPx * 1.15, clipW + 6, fontPx * 2.3);
            ctx.clip();

            // Vocal-reactive glow stroke around sung syllable
            ctx.lineWidth = Math.max(2.2, (4.0 + vocalBoost * 3.0) * scaleFactor);
            ctx.strokeStyle = rgba(settings.color1, clamp(0.45 + vocalBoost * 0.35, 0.45, 0.9) * alpha);
            ctx.strokeText(w.text, drawX, 0);

            // Bright leading-edge gradient so the singer's eye locks instantly to current syllable
            const grad = ctx.createLinearGradient(drawX, 0, drawX + ww, 0);
            grad.addColorStop(0, settings.color1);
            grad.addColorStop(clamp(wordProg.activeWordProgress * 0.85, 0, 0.95), settings.color1);
            grad.addColorStop(1, '#ffffff');
            ctx.fillStyle = grad;
            ctx.fillText(w.text, drawX, 0);
            ctx.restore();
          }
        } else {
          // Upcoming unsung word (high enough contrast for singers to read ahead easily)
          ctx.fillStyle = rgba(settings.lyricColor, 0.56);
          ctx.fillText(w.text, drawX, 0);
        }
        ctx.restore();
      }
      ctx.restore();

      // Upcoming next-line preview below (classic dual-line karaoke display)
      const nextLine = lyrics[activeIdx + 1];
      if (nextLine && nextLine.time - effectiveTime <= 8) {
        const previewFade = clamp(progress.opacity * 0.52, 0, 0.52);
        drawNextLinePreview(nextLine, previewFade);
      }
      return;
    }

    // ---------------------------------------------------------
    // MODE 2: WORD-SYNCED TYPEWRITER
    // ---------------------------------------------------------
    if (anim === 'typewriter' && wordProg.words.length > 0) {
      ctx.textAlign = 'left';
      for (let i = 0; i < wordProg.words.length; i++) {
        if (i > wordProg.activeWordIndex && wordProg.activeWordIndex >= 0) break;
        const w = wordProg.words[i];
        const wx = wordPositionsX[i];
        const isCurrent = i === wordProg.activeWordIndex;
        const shown =
          wordProg.activeWordIndex < 0
            ? ''
            : isCurrent
              ? w.text.slice(0, Math.max(1, Math.ceil(w.text.length * wordProg.activeWordProgress)))
              : w.text;
        if (!shown) continue;

        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillText(shown, wx, 1.5 * scaleFactor);
        if (isCurrent && settings.lyricVocalSync) {
          ctx.lineWidth = Math.max(1.8, (2.6 + vocalBoost * 2.2) * scaleFactor);
          ctx.strokeStyle = rgba(settings.color1, (0.28 + vocalBoost * 0.3) * alpha);
          ctx.strokeText(shown, wx, 0);
        }
        ctx.fillStyle = isCurrent ? settings.color1 : settings.lyricColor;
        ctx.fillText(shown, wx, 0);
      }
      ctx.restore();
      return;
    }

    // ---------------------------------------------------------
    // MODES 3–10: WORD-AWARE, VOCAL-REACTIVE CINEMATIC LYRICS
    // ---------------------------------------------------------
    if (wordProg.words.length > 0) {
      ctx.textAlign = 'left';
      const blurT = anim === 'blurReveal' ? clamp(progress.elapsed / 0.26, 0, 1) : 1;
      const blurSpread = anim === 'blurReveal' ? (1 - blurT) * 5.5 * scaleFactor : 0;

      for (let i = 0; i < wordProg.words.length; i++) {
        const w = wordProg.words[i];
        const wx = wordPositionsX[i];
        const ww = wordWidths[i];
        const isCurrent = i === wordProg.activeWordIndex;
        const isPast = i < wordProg.activeWordIndex;
        const boostGlow =
          isCurrent && settings.lyricVocalSync
            ? vocalBoost * 0.42
            : 0;

        ctx.save();
        if (isCurrent && (anim === 'bounce' || anim === 'zoomIn')) {
          ctx.translate(wx + ww / 2, -(1 + vocalBoost * 2.2) * scaleFactor);
          const ws = 1 + 0.03 + vocalBoost * 0.03;
          ctx.scale(ws, ws);
        } else {
          ctx.translate(wx + ww / 2, 0);
        }
        const drawX = -ww / 2;

        if (blurSpread > 0.7) {
          ctx.fillStyle = rgba(settings.lyricColor, 0.18 * alpha);
          ctx.fillText(w.text, drawX - blurSpread, 0);
          ctx.fillText(w.text, drawX + blurSpread, 0);
        }

        if (anim === 'softGlow' || anim === 'fadeGlow' || (isCurrent && settings.lyricVocalSync)) {
          ctx.lineWidth = Math.max(2, (3.4 + boostGlow * 5) * scaleFactor);
          ctx.strokeStyle = rgba(
            settings.color1,
            clamp((isCurrent ? 0.34 + boostGlow : 0.22) * alpha, 0, 0.85)
          );
          ctx.strokeText(w.text, drawX, 0);
        } else {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
          ctx.fillText(w.text, drawX, 1.5 * scaleFactor);
        }

        if (isCurrent) {
          ctx.fillStyle = settings.lyricVocalSync ? '#ffffff' : settings.lyricColor;
        } else if (isPast) {
          ctx.fillStyle = rgba(settings.lyricColor, 0.96);
        } else {
          ctx.fillStyle = rgba(settings.lyricColor, 0.74);
        }
        ctx.fillText(w.text, drawX, 0);
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    // Fallback single-string draw
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillText(line.text, 0, 1.5 * scaleFactor, maxW);
    ctx.fillStyle = settings.lyricColor;
    ctx.fillText(line.text, 0, 0, maxW);
    ctx.restore();
  }

  private drawAtmosphereOverlays(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    settings: VisualizerSettings,
    bass: number,
    _animTime: number
  ): void {
    const preset = BACKGROUND_PRESETS.find((p) => p.id === settings.bgPreset) || BACKGROUND_PRESETS[0];
    const isBakedPhoto =
      settings.bgType === 'image' ||
      (settings.bgType === 'preset' && preset.kind === 'photo');

    // Vignette & grain only needed here for video/gradient modes (baked into bgCacheCanvas for photos)
    if (!isBakedPhoto) {
      if (settings.bgVignette > 0.01) {
        const vig = ctx.createRadialGradient(
          width * 0.5,
          height * 0.48,
          Math.min(width, height) * 0.28,
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.72
        );
        vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vig.addColorStop(1, `rgba(0, 0, 0, ${clamp(settings.bgVignette, 0, 0.96).toFixed(3)})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, width, height);
      }

      if (settings.bgGrain > 0.01 && this.grainPattern) {
        ctx.save();
        ctx.globalAlpha = clamp(settings.bgGrain * 0.28, 0, 0.14);
        ctx.fillStyle = this.grainPattern;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }

    // Subtle edge pulse glow
    if (settings.bassPulseEnabled && settings.pulseTargetBorder && bass > 0.08) {
      ctx.save();
      ctx.strokeStyle = rgba(settings.color1, clamp(bass * 0.35, 0, 0.42));
      ctx.lineWidth = Math.max(2, bass * 8);
      ctx.strokeRect(0, 0, width, height);
      ctx.restore();
    }
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}
