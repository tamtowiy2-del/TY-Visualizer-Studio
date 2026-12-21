import { useCallback, useEffect, useRef, useState } from 'react';
import { CloudSyncModal } from './components/CloudSyncModal';
import { ControlSidebar } from './components/ControlSidebar';
import { ExportModal } from './components/ExportModal';
import { OpeningSplash } from './components/OpeningSplash';
import { PreviewStage } from './components/PreviewStage';
import { ThemeModal } from './components/ThemeModal';
import { TopHeader } from './components/TopHeader';
import type {
  AudioSourceInfo,
  ExportFps,
  ExportResolution,
  LyricLine,
  PresetId,
  SidebarTab,
  ThemeId,
  ThemeMode,
  VisualizerSettings,
} from './types/studio';
import {
  parseLrc,
  shiftAllLyrics,
  shiftLyricLine,
  tapSyncLyricLine,
} from './utils/lrc';
import {
  BACKGROUND_PRESETS,
  DEFAULT_SETTINGS,
  STUDIO_PRESETS,
} from './utils/presets';
import { getApiUrl, safeReadJson } from './utils/api';
import {
  AUTO_FULLSCREEN_EVENTS,
  FULLSCREEN_CHANGE_EVENTS,
  isFullscreenActive,
  requestAppFullscreen,
  shouldAttemptAutoFullscreen,
  toggleAppFullscreen,
} from './utils/fullscreen';
import {
  buildExportFilename,
  getExportBitrate,
  getExportDimensions,
  selectBestRecorderMime,
} from './utils/studioMath';
import {
  applyThemeToDocument,
  DARK_THEMES,
  DEFAULT_THEME_ID,
  getThemeById,
  LIGHT_THEMES,
} from './utils/themes';
import { VisualizerRenderer } from './utils/visualizerRenderer';

const THEME_STORAGE_KEY = 'ty-visualizer-theme-id';

export default function App() {
  const [settings, setSettings] = useState<VisualizerSettings>(DEFAULT_SETTINGS);
  const [activePresetId, setActivePresetId] = useState<PresetId | null>('melancholic-slow-rock');
  const [activeTab, setActiveTab] = useState<SidebarTab>('visual');
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);

  const [audioSource, setAudioSource] = useState<AudioSourceInfo>({
    type: 'none',
    name: '',
    mimeType: '',
    duration: 0,
    sizeBytes: 0,
  });
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [fpsDisplay, setFpsDisplay] = useState(60);
  const [toast, setToast] = useState<{ message: string; kind: 'info' | 'error' } | null>(null);

  const [customBgName, setCustomBgName] = useState<string | null>(null);
  const [logoName, setLogoName] = useState<string | null>(null);

  // App theme state (6 dark + 6 light palettes, persisted in localStorage)
  const [themeId, setThemeId] = useState<ThemeId>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      return getThemeById(saved).id;
    } catch {
      return DEFAULT_THEME_ID;
    }
  });
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [activeCloudProjectId, setActiveCloudProjectId] = useState<string | null>(null);
  const activeTheme = getThemeById(themeId);

  // Cinematic opening splash screen
  const [showSplash, setShowSplash] = useState(true);

  // Auto-fullscreen state (synced with browser Fullscreen API)
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isFullscreenActive());
  const autoFullscreenDoneRef = useRef<boolean>(isFullscreenActive());

  // Export modal & recorder state
  const [exportOpen, setExportOpen] = useState(false);
  const [exportResolution, setExportResolution] = useState<ExportResolution>('1080p');
  const [exportFps, setExportFps] = useState<ExportFps>(30);
  const [isRecording, setIsRecording] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [exportTargetDuration, setExportTargetDuration] = useState(0);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedFilename, setRecordedFilename] = useState('ty-visualizer-studio.mp4');
  const [autoDownloaded, setAutoDownloaded] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Canvas & render refs (kept out of React state so 60Hz loop never triggers re-renders)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<VisualizerRenderer | null>(null);
  const settingsRef = useRef<VisualizerSettings>(settings);
  const lyricsRef = useRef<LyricLine[]>(lyrics);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const timeRef = useRef<number>(0);
  const audioSourceRef = useRef<AudioSourceInfo>(audioSource);
  const exportResRef = useRef<ExportResolution>(exportResolution);

  // Web Audio refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const mediaDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioElSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const freqDataRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(256)));
  const timeDataRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(512)));

  // Media assets refs
  const bgImageRef = useRef<HTMLImageElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const bgUrlRef = useRef<string | null>(null);
  const logoImageRef = useRef<HTMLImageElement | null>(null);
  const logoUrlRef = useRef<string | null>(null);
  const presetImagesRef = useRef<Record<string, HTMLImageElement>>({});

  // MediaRecorder refs
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const isRecordingRef = useRef<boolean>(false);
  const cancelExportRef = useRef<boolean>(false);
  const exportStartMsRef = useRef<number>(0);
  const exportDurationRef = useRef<number>(0);
  const recordedUrlRef = useRef<string | null>(null);
  const exportAudioTokenRef = useRef<string | null>(null);
  const audioFileRef = useRef<File | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
    if (analyserRef.current) {
      if (analyserRef.current.fftSize !== settings.fftSize) {
        analyserRef.current.fftSize = settings.fftSize;
        freqDataRef.current = new Uint8Array(new ArrayBuffer(analyserRef.current.frequencyBinCount));
        timeDataRef.current = new Uint8Array(new ArrayBuffer(analyserRef.current.fftSize));
      }
      analyserRef.current.smoothingTimeConstant = settings.smoothing;
    }
  }, [settings]);

  useEffect(() => {
    lyricsRef.current = lyrics;
  }, [lyrics]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    audioSourceRef.current = audioSource;
  }, [audioSource]);

  useEffect(() => {
    audioFileRef.current = audioFile;
  }, [audioFile]);

  useEffect(() => {
    exportResRef.current = exportResolution;
  }, [exportResolution]);

  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  useEffect(() => {
    recordedUrlRef.current = recordedUrl;
  }, [recordedUrl]);

  useEffect(() => {
    if (gainRef.current) {
      gainRef.current.gain.value = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  useEffect(() => {
    const theme = getThemeById(themeId);
    applyThemeToDocument(theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme.id);
    } catch {
      // Ignore storage quota errors in restricted preview sandboxes
    }
  }, [themeId]);

  // Zero-delay auto-fullscreen on open + instant first-gesture fallback if blocked by browser policy
  useEffect(() => {
    let gestureListenersAttached = false;

    const removeGestureListeners = () => {
      if (!gestureListenersAttached) return;
      gestureListenersAttached = false;
      AUTO_FULLSCREEN_EVENTS.forEach((eventName) => {
        window.removeEventListener(eventName, handleFirstGesture, true);
      });
    };

    const syncFullscreen = () => {
      const active = isFullscreenActive();
      setIsFullscreen(active);
      if (active) {
        autoFullscreenDoneRef.current = true;
        removeGestureListeners();
      }
    };

    const handleFirstGesture = (event: Event) => {
      if (autoFullscreenDoneRef.current) {
        removeGestureListeners();
        return;
      }
      if (event instanceof KeyboardEvent && event.key === 'Escape') {
        return;
      }
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('[data-fullscreen-toggle="true"]')
      ) {
        return;
      }
      if (!shouldAttemptAutoFullscreen()) {
        autoFullscreenDoneRef.current = true;
        removeGestureListeners();
        return;
      }
      void requestAppFullscreen().then((entered) => {
        if (entered) {
          autoFullscreenDoneRef.current = true;
          setIsFullscreen(true);
          removeGestureListeners();
        }
      });
    };

    FULLSCREEN_CHANGE_EVENTS.forEach((eventName) => {
      document.addEventListener(eventName, syncFullscreen);
    });

    if (!autoFullscreenDoneRef.current && shouldAttemptAutoFullscreen()) {
      gestureListenersAttached = true;
      AUTO_FULLSCREEN_EVENTS.forEach((eventName) => {
        window.addEventListener(eventName, handleFirstGesture, { capture: true, passive: true });
      });
    }

    return () => {
      removeGestureListeners();
      FULLSCREEN_CHANGE_EVENTS.forEach((eventName) => {
        document.removeEventListener(eventName, syncFullscreen);
      });
    };
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    autoFullscreenDoneRef.current = true;
    void toggleAppFullscreen().then((active) => {
      setIsFullscreen(active);
    });
  }, []);

  const handleThemeModeChange = useCallback((mode: ThemeMode) => {
    setThemeId((prevId) => {
      const current = getThemeById(prevId);
      if (current.mode === mode) return prevId;
      const fromList = current.mode === 'dark' ? DARK_THEMES : LIGHT_THEMES;
      const toList = mode === 'dark' ? DARK_THEMES : LIGHT_THEMES;
      const idx = Math.max(0, fromList.findIndex((item) => item.id === current.id));
      return (toList[idx] ?? toList[0]).id;
    });
  }, []);

  const showToastRef = useRef<(message: string, kind?: 'info' | 'error') => void>(() => {});
  const showToast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToast({ message, kind });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);
  showToastRef.current = showToast;

  // Preload built-in photo backdrop assets
  useEffect(() => {
    BACKGROUND_PRESETS.forEach((preset) => {
      if (preset.kind === 'photo' && preset.imageSrc) {
        const img = new Image();
        img.src = preset.imageSrc;
        presetImagesRef.current[preset.id] = img;
      }
    });
  }, []);

  // Initialize shared AudioContext graph lazily on first user gesture
  const ensureAudioGraph = useCallback(() => {
    if (audioCtxRef.current && analyserRef.current && gainRef.current) {
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
      return {
        ctx: audioCtxRef.current,
        analyser: analyserRef.current,
        gain: gainRef.current,
        mediaDest: mediaDestRef.current!,
      };
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = settingsRef.current.fftSize;
    analyser.smoothingTimeConstant = settingsRef.current.smoothing;

    const gain = ctx.createGain();
    gain.gain.value = isMuted ? 0 : volume;

    const mediaDest = ctx.createMediaStreamDestination();

    // Signal path:
    //   elSource -> analyser -> gain -> speakers (respects mute/volume)
    //   elSource -> mediaDest (ALWAYS full volume, independent of speaker mute!)
    analyser.connect(gain);
    gain.connect(ctx.destination);

    audioCtxRef.current = ctx;
    analyserRef.current = analyser;
    gainRef.current = gain;
    mediaDestRef.current = mediaDest;

    freqDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    timeDataRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize));

    // Attach HTMLAudioElement once
    if (!audioElRef.current) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.volume = 1;
      el.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          setDuration(el.duration);
          setAudioSource((prev) =>
            prev.type === 'file' ? { ...prev, duration: el.duration } : prev
          );
        }
      });
      el.addEventListener('ended', () => {
        setIsPlaying(false);
        isPlayingRef.current = false;
        if (
          isRecordingRef.current &&
          recorderRef.current &&
          recorderRef.current.state !== 'inactive'
        ) {
          recorderRef.current.stop();
        }
      });
      el.addEventListener('error', () => {
        if (!el.src) return;
        setIsPlaying(false);
        isPlayingRef.current = false;
        showToastRef.current(
          'File audio gagal diputar atau format tidak didukung browser.',
          'error'
        );
      });
      audioElRef.current = el;
    }

    if (!audioElSourceRef.current && audioElRef.current) {
      const elSource = ctx.createMediaElementSource(audioElRef.current);
      elSource.connect(analyser);
      // Direct parallel tap to MediaStreamDestination so speaker mute NEVER silences video export
      elSource.connect(mediaDest);
      audioElSourceRef.current = elSource;
    }

    return { ctx, analyser, gain, mediaDest };
  }, [isMuted, volume]);

  const handleUpdateSettings = useCallback((patch: Partial<VisualizerSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if (
      patch.mode !== undefined ||
      patch.colorScheme !== undefined ||
      patch.color1 !== undefined
    ) {
      setActivePresetId(null);
    }
  }, []);

  const handleApplyPreset = useCallback(
    (presetId: PresetId) => {
      const preset = STUDIO_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      setSettings((prev) => ({ ...prev, ...preset.settings }));
      setActivePresetId(presetId);
      showToast(`Preset "${preset.name}" diterapkan.`);
    },
    [showToast]
  );

  const handleReset = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    setActivePresetId('melancholic-slow-rock');
    showToast('Pengaturan dikembalikan ke standar.');
  }, [showToast]);

  const handleImportAudio = useCallback(
    (file: File) => {
      const validExt = /\.(mp3|wav|m4a|ogg|flac|webm)$/i.test(file.name);
      if (!file.type.startsWith('audio/') && !validExt) {
        showToast('Format file tidak didukung. Pilih MP3, WAV, M4A, atau OGG.', 'error');
        return;
      }

      const { ctx } = ensureAudioGraph();
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      audioUrlRef.current = url;

      if (audioElRef.current) {
        audioElRef.current.src = url;
        audioElRef.current.currentTime = 0;
        void audioElRef.current.play().catch(() => {});
      }

      setAudioFile(file);
      setAudioSource({
        type: 'file',
        name: file.name,
        mimeType: file.type || 'audio/mpeg',
        duration: 0,
        sizeBytes: file.size,
      });
      setCurrentTime(0);
      timeRef.current = 0;
      setIsPlaying(true);
      isPlayingRef.current = true;

      // Update song title nicely from filename if still default
      const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (cleanName) {
        setSettings((prev) =>
          prev.songTitle === DEFAULT_SETTINGS.songTitle
            ? { ...prev, songTitle: cleanName }
            : prev
        );
      }
      showToast(`Audio dimuat: ${file.name}`);
    },
    [ensureAudioGraph, showToast]
  );

  const handleTogglePlay = useCallback(() => {
    if (audioSourceRef.current.type === 'none' || !audioElRef.current) {
      showToast('Unggah file audio terlebih dahulu (.mp3, .wav, .m4a, .ogg).');
      return;
    }
    const { ctx } = ensureAudioGraph();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    if (audioElRef.current.paused) {
      audioElRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
          isPlayingRef.current = true;
        })
        .catch(() => {
          setIsPlaying(false);
          isPlayingRef.current = false;
          showToast('Gagal memutar audio. Klik tombol Putar kembali.', 'error');
        });
    } else {
      audioElRef.current.pause();
      setIsPlaying(false);
      isPlayingRef.current = false;
    }
  }, [ensureAudioGraph, showToast]);

  const handleSeek = useCallback((seconds: number) => {
    if (duration <= 0) return;
    const safe = Math.max(0, Math.min(duration, seconds));
    timeRef.current = safe;
    setCurrentTime(safe);
    if (audioElRef.current) {
      audioElRef.current.currentTime = safe;
    }
  }, [duration]);

  const handleSkip = useCallback(
    (delta: number) => {
      handleSeek(timeRef.current + delta);
    },
    [handleSeek]
  );

  const handleImportLyrics = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const parsed = parseLrc(text);
        if (parsed.length === 0) {
          showToast('File lirik kosong atau tidak terbaca.', 'error');
          return;
        }
        setLyrics(parsed);
        setActiveTab('lyrics');
        showToast(`${parsed.length} baris lirik dimuat dari ${file.name}.`);
      };
      reader.onerror = () => {
        showToast(`Gagal membaca file lirik "${file.name}".`, 'error');
      };
      reader.readAsText(file, 'utf-8');
    },
    [showToast]
  );

  const handleUploadBackground = useCallback(
    (file: File) => {
      if (bgUrlRef.current) {
        URL.revokeObjectURL(bgUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      bgUrlRef.current = url;
      setCustomBgName(file.name);

      if (file.type.startsWith('video/') || /\.(mp4|webm)$/i.test(file.name)) {
        const video = document.createElement('video');
        video.src = url;
        video.loop = true;
        video.muted = true;
        video.playsInline = true;
        video.onerror = () => {
          if (bgVideoRef.current === video) {
            bgVideoRef.current = null;
            setCustomBgName(null);
            setSettings((prev) => ({ ...prev, bgType: 'preset' }));
          }
          showToast(`Video background "${file.name}" gagal dimuat.`, 'error');
        };
        void video.play().catch(() => {});
        bgVideoRef.current = video;
        setSettings((prev) => ({ ...prev, bgType: 'video' }));
        showToast(`Video background dimuat: ${file.name}`);
      } else {
        const img = new Image();
        img.onerror = () => {
          if (bgImageRef.current === img) {
            bgImageRef.current = null;
            setCustomBgName(null);
            setSettings((prev) => ({ ...prev, bgType: 'preset' }));
          }
          showToast(`Gambar background "${file.name}" gagal dimuat.`, 'error');
        };
        img.src = url;
        bgImageRef.current = img;
        setSettings((prev) => ({ ...prev, bgType: 'image' }));
        showToast(`Gambar background dimuat: ${file.name}`);
      }
    },
    [showToast]
  );

  const handleClearBackground = useCallback(() => {
    if (bgUrlRef.current) {
      URL.revokeObjectURL(bgUrlRef.current);
      bgUrlRef.current = null;
    }
    bgVideoRef.current?.pause();
    bgVideoRef.current = null;
    bgImageRef.current = null;
    setCustomBgName(null);
    setSettings((prev) => ({ ...prev, bgType: 'preset' }));
  }, []);

  const handleUploadLogo = useCallback(
    (file: File) => {
      if (logoUrlRef.current) {
        URL.revokeObjectURL(logoUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      logoUrlRef.current = url;
      const img = new Image();
      img.onerror = () => {
        if (logoImageRef.current === img) {
          logoImageRef.current = null;
          setLogoName(null);
        }
        showToast(`Gambar logo "${file.name}" gagal dimuat.`, 'error');
      };
      img.src = url;
      logoImageRef.current = img;
      setLogoName(file.name);
      showToast(`Logo dimuat: ${file.name}`);
    },
    [showToast]
  );

  const handleClearLogo = useCallback(() => {
    if (logoUrlRef.current) {
      URL.revokeObjectURL(logoUrlRef.current);
      logoUrlRef.current = null;
    }
    logoImageRef.current = null;
    setLogoName(null);
  }, []);

  // Keyboard shortcuts (Space = Play/Pause, Arrows = Seek)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleSkip(-5);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleSkip(5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleSkip]);

  // Main Canvas animation loop (mounts once, reads live refs at 60Hz)
  useEffect(() => {
    if (!rendererRef.current) {
      rendererRef.current = new VisualizerRenderer();
    }
    let rafId = 0;
    let frames = 0;
    let lastFpsCheck = performance.now();
    let lastTimeUiSync = 0;
    let lastRenderMs = 0;

    const renderFrame = (nowMs: number) => {
      // Smooth full 60 FPS when playing/recording; calm 24 FPS breathing preview when idle
      const minInterval = isPlayingRef.current ? 0 : 42;
      if (nowMs - lastRenderMs < minInterval) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }
      lastRenderMs = nowMs;

      const canvas = canvasRef.current;
      const renderer = rendererRef.current;
      if (canvas && renderer) {
        const s = settingsRef.current;
        // Keep interactive preview responsive (capped at 1080p); use full 2K/4K resolution only when exporting
        const renderRes: ExportResolution = isRecordingRef.current
          ? exportResRef.current
          : exportResRef.current === '2k' || exportResRef.current === '4k'
            ? '1080p'
            : exportResRef.current;
        const dims = getExportDimensions(s.aspectRatio, renderRes);
        if (canvas.width !== dims.width || canvas.height !== dims.height) {
          canvas.width = dims.width;
          canvas.height = dims.height;
        }

        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          if (analyserRef.current && isPlayingRef.current) {
            analyserRef.current.getByteFrequencyData(freqDataRef.current);
            analyserRef.current.getByteTimeDomainData(timeDataRef.current);
          }

          if (
            audioSourceRef.current.type === 'file' &&
            audioElRef.current &&
            !audioElRef.current.paused
          ) {
            timeRef.current = audioElRef.current.currentTime;
          }

          renderer.render(ctx, {
            width: dims.width,
            height: dims.height,
            timeSeconds: timeRef.current,
            animTime: nowMs / 1000,
            isPlaying: isPlayingRef.current,
            frequencyData: freqDataRef.current,
            timeDomainData: timeDataRef.current,
            settings: s,
            lyrics: lyricsRef.current,
            bgImage: bgImageRef.current,
            bgVideo: bgVideoRef.current,
            presetImages: presetImagesRef.current,
            logoImage: logoImageRef.current,
          });
        }
      }

      // Update UI clock at ~10Hz instead of 60Hz
      if (nowMs - lastTimeUiSync > 110) {
        setCurrentTime(timeRef.current);
        lastTimeUiSync = nowMs;
      }

      frames += 1;
      if (nowMs - lastFpsCheck >= 1000) {
        setFpsDisplay(frames);
        frames = 0;
        lastFpsCheck = nowMs;
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // Cleanup object URLs & AudioContext strictly on unmount (never on recordedUrl changes!)
  useEffect(() => {
    return () => {
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
      if (bgUrlRef.current) {
        URL.revokeObjectURL(bgUrlRef.current);
        bgUrlRef.current = null;
      }
      if (logoUrlRef.current) {
        URL.revokeObjectURL(logoUrlRef.current);
        logoUrlRef.current = null;
      }
      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
        recordedUrlRef.current = null;
      }
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  // Automated one-click MP4 Video Export:
  // Rewinds audio to 00:00 -> records full track -> auto-stops -> converts to universal H.264/AAC MP4 -> auto-downloads
  const triggerAutoDownload = useCallback((url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      document.body.removeChild(a);
    }, 300);
  }, []);

  const handleStartExport = useCallback(async () => {
    setExportError(null);
    setAutoDownloaded(false);
    cancelExportRef.current = false;
    exportAudioTokenRef.current = null;

    const canvas = canvasRef.current;
    if (!canvas) {
      setExportError('Kanvas tidak tersedia untuk perekaman.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setExportError('Browser ini tidak mendukung MediaRecorder API untuk ekspor video.');
      return;
    }

    try {
      const { ctx, mediaDest } = ensureAudioGraph();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      if (audioSourceRef.current.type !== 'file' || !audioElRef.current) {
        setExportError('Silakan impor file audio terlebih dahulu sebelum mengekspor video.');
        return;
      }

      // Upload original uploaded audio file to server in parallel so FFmpeg GUARANTEES
      // crystal-clear music muxed into the downloaded MP4 even if browser drops WebM audio track
      const currentAudioFile = audioFileRef.current;
      let uploadPromise: Promise<string | null> = Promise.resolve(null);
      if (currentAudioFile) {
        const extMatch = currentAudioFile.name.match(/\.[a-z0-9]+$/i);
        const audioExt = extMatch ? extMatch[0].toLowerCase() : '.mp3';
        const audioMime = (currentAudioFile.type || 'audio/mpeg').split(';')[0].trim() || 'audio/mpeg';
        uploadPromise = fetch(getApiUrl('/api/export/audio'), {
          method: 'POST',
          headers: {
            'Content-Type': audioMime,
            'X-Audio-Ext': audioExt,
          },
          body: currentAudioFile,
        })
          .then(async (res) => {
            if (!res.ok) return null;
            const parsed = await safeReadJson<{ audioToken?: string }>(res);
            return typeof parsed.data?.audioToken === 'string'
              ? parsed.data.audioToken
              : null;
          })
          .catch(() => null);
      }

      // Always rewind and await playback start BEFORE starting MediaRecorder so audio flows from frame 0
      const audioEl = audioElRef.current;
      const elDur = audioEl.duration;
      const targetDuration =
        Number.isFinite(elDur) && elDur > 1 ? elDur : Math.max(1, duration);
      audioEl.currentTime = 0;
      audioEl.muted = false;
      audioEl.volume = 1;
      timeRef.current = 0;
      setCurrentTime(0);
      await audioEl.play();
      setIsPlaying(true);
      isPlayingRef.current = true;

      exportDurationRef.current = targetDuration;
      setExportTargetDuration(targetDuration);

      // Immediately resize canvas to exact target resolution (including 2K / 4K) before capturing stream
      const exportDims = getExportDimensions(settingsRef.current.aspectRatio, exportResolution);
      canvas.width = exportDims.width;
      canvas.height = exportDims.height;

      const videoStream = canvas.captureStream(exportFps);
      const combined = new MediaStream();
      videoStream.getVideoTracks().forEach((track) => combined.addTrack(track));
      mediaDest.stream.getAudioTracks().forEach((track) => combined.addTrack(track));

      // Wait briefly for original audio upload token (won't block if backend is unreachable)
      void uploadPromise.then((tok) => {
        exportAudioTokenRef.current = tok;
      });

      const { mimeType, isNativeMp4 } = selectBestRecorderMime((type) =>
        MediaRecorder.isTypeSupported(type)
      );

      const recorder = new MediaRecorder(
        combined,
        mimeType
          ? {
              mimeType,
              videoBitsPerSecond: getExportBitrate(exportResolution),
              audioBitsPerSecond: 192_000,
            }
          : { audioBitsPerSecond: 192_000 }
      );

      recordChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        if (recordTimerRef.current !== null) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        isRecordingRef.current = false;
        setIsRecording(false);

        // Pause audio neatly when export finishes
        if (audioElRef.current) {
          audioElRef.current.pause();
        }
        setIsPlaying(false);
        isPlayingRef.current = false;

        if (cancelExportRef.current) {
          recordChunksRef.current = [];
          cancelExportRef.current = false;
          showToast('Export video dibatalkan.');
          return;
        }

        const targetFilename = buildExportFilename(
          settingsRef.current.songTitle,
          exportResolution,
          'mp4'
        );
        const webmFilename = buildExportFilename(
          settingsRef.current.songTitle,
          exportResolution,
          'webm'
        );
        const rawBlob = new Blob(recordChunksRef.current, {
          type: mimeType || 'video/webm',
        });

        const finishAndAutoDownload = (
          finalBlob: Blob,
          filename: string,
          customToast?: string
        ) => {
          if (recordedUrlRef.current) {
            URL.revokeObjectURL(recordedUrlRef.current);
          }
          const url = URL.createObjectURL(finalBlob);
          recordedUrlRef.current = url;
          setRecordedFilename(filename);
          setRecordedUrl(url);
          triggerAutoDownload(url, filename);
          setAutoDownloaded(true);
          showToast(customToast ?? `Video ${filename} otomatis diunduh!`);
        };

        // Always transcode/mux via FFmpeg when available so universal H.264/AAC MP4 music is guaranteed!
        setIsConverting(true);
        const cleanMime = (rawBlob.type || 'video/webm').split(';')[0].trim() || 'video/webm';
        void (async () => {
          let audioToken = exportAudioTokenRef.current;
          if (!audioToken && uploadPromise) {
            audioToken = await uploadPromise;
          }
          if (isNativeMp4 && !audioToken) {
            finishAndAutoDownload(
              new Blob(recordChunksRef.current, { type: 'video/mp4' }),
              targetFilename
            );
            setIsConverting(false);
            return;
          }

          const headers: Record<string, string> = {
            'Content-Type': cleanMime,
            'X-Export-Filename': targetFilename,
          };
          if (audioToken) {
            headers['X-Audio-Token'] = audioToken;
          }

          try {
            const res = await fetch(getApiUrl('/api/export/mp4'), {
              method: 'POST',
              headers,
              body: rawBlob,
            });
            if (!res.ok) {
              if (isNativeMp4) {
                // Graceful fallback to native browser MP4 (now with direct mediaDest audio!)
                finishAndAutoDownload(
                  new Blob(recordChunksRef.current, { type: 'video/mp4' }),
                  targetFilename
                );
                return;
              }
              const errRes = await safeReadJson<{ error?: string }>(res);
              const noFfmpegBackend =
                res.status === 404 ||
                res.status === 405 ||
                res.status === 501 ||
                res.status === 503 ||
                errRes.isHtml;
              if (noFfmpegBackend && rawBlob.size > 0) {
                // Static host (e.g. Netlify without FFmpeg backend): deliver recorded WebM with direct audio
                finishAndAutoDownload(
                  rawBlob,
                  webmFilename,
                  `Video + musik disimpan sebagai ${webmFilename} (server FFmpeg MP4 belum aktif di hosting ini).`
                );
                return;
              }
              throw new Error(
                errRes.data?.error || 'Gagal mengonversi rekaman ke format MP4.'
              );
            }
            const mp4Blob = await res.blob();
            finishAndAutoDownload(new Blob([mp4Blob], { type: 'video/mp4' }), targetFilename);
          } catch (err: unknown) {
            if (isNativeMp4) {
              finishAndAutoDownload(
                new Blob(recordChunksRef.current, { type: 'video/mp4' }),
                targetFilename
              );
              return;
            }
            if (rawBlob.size > 0) {
              finishAndAutoDownload(
                rawBlob,
                webmFilename,
                `Video + musik disimpan sebagai ${webmFilename}. Untuk MP4 universal, gunakan Chrome/Edge terbaru atau hubungkan server FFmpeg.`
              );
              return;
            }
            const msg =
              err instanceof Error
                ? err.message
                : 'Gagal mengonversi rekaman ke format MP4.';
            setExportError(msg);
          } finally {
            exportAudioTokenRef.current = null;
            setIsConverting(false);
          }
        })();
      };

      exportStartMsRef.current = performance.now();
      isRecordingRef.current = true;
      recorder.start(250);
      recorderRef.current = recorder;
      setRecordingSeconds(0);
      setIsRecording(true);

      recordTimerRef.current = window.setInterval(() => {
        const elapsed = (performance.now() - exportStartMsRef.current) / 1000;
        setRecordingSeconds(Math.min(targetDuration, elapsed));
        if (elapsed >= targetDuration) {
          if (recorderRef.current && recorderRef.current.state !== 'inactive') {
            recorderRef.current.stop();
          }
        }
      }, 200);
    } catch (err: unknown) {
      isRecordingRef.current = false;
      const msg =
        err instanceof Error ? err.message : 'Gagal memulai export video otomatis.';
      setExportError(msg);
    }
  }, [
    duration,
    ensureAudioGraph,
    exportFps,
    exportResolution,
    showToast,
    triggerAutoDownload,
  ]);

  const handleStopEarly = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  }, []);

  const handleCancelExport = useCallback(() => {
    cancelExportRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      isRecordingRef.current = false;
      setIsRecording(false);
    }
  }, []);

  return (
    <div
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      className="flex min-h-screen flex-col bg-[var(--ui-bg)] text-[var(--ui-text)] lg:h-screen lg:overflow-hidden"
    >
      <TopHeader
        aspectRatio={settings.aspectRatio}
        onAspectRatioChange={(aspectRatio) => handleUpdateSettings({ aspectRatio })}
        onImportAudio={handleImportAudio}
        onImportLyrics={handleImportLyrics}
        onOpenTheme={() => setThemeModalOpen(true)}
        themeSwatch={activeTheme.swatch}
        onOpenCloud={() => setCloudModalOpen(true)}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleFullscreen}
        onOpenExport={() => setExportOpen(true)}
        isRecording={isRecording}
      />

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <PreviewStage
          canvasRef={canvasRef}
          aspectRatio={settings.aspectRatio}
          onAspectRatioChange={(aspectRatio) => handleUpdateSettings({ aspectRatio })}
          exportResolution={exportResolution}
          fps={fpsDisplay}
          audioSource={audioSource}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          volume={volume}
          isMuted={isMuted}
          isRecording={isRecording}
          onTogglePlay={handleTogglePlay}
          onSkip={handleSkip}
          onSeek={handleSeek}
          onVolumeChange={(v) => {
            setVolume(v);
            if (v > 0 && isMuted) setIsMuted(false);
          }}
          onToggleMute={() => setIsMuted((m) => !m)}
          onDropAudioFile={handleImportAudio}
        />

        <ControlSidebar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          settings={settings}
          activePresetId={activePresetId}
          onApplyPreset={handleApplyPreset}
          onReset={handleReset}
          onChange={handleUpdateSettings}
          customBgName={customBgName}
          onUploadBackground={handleUploadBackground}
          onClearBackground={handleClearBackground}
          logoName={logoName}
          onUploadLogo={handleUploadLogo}
          onClearLogo={handleClearLogo}
          lyrics={lyrics}
          currentTime={currentTime}
          audioSource={audioSource}
          audioFile={audioFile}
          onLyricsChange={setLyrics}
          onShiftLine={(id, delta) => setLyrics((prev) => shiftLyricLine(prev, id, delta))}
          onShiftAll={(delta) => setLyrics((prev) => shiftAllLyrics(prev, delta))}
          onTapSyncLine={(id) =>
            setLyrics((prev) => tapSyncLyricLine(prev, id, timeRef.current))
          }
          onSeekToTime={handleSeek}
        />
      </div>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        aspectRatio={settings.aspectRatio}
        resolution={exportResolution}
        fps={exportFps}
        onResolutionChange={setExportResolution}
        onFpsChange={setExportFps}
        isRecording={isRecording}
        isConverting={isConverting}
        recordingSeconds={recordingSeconds}
        targetDurationSeconds={exportTargetDuration}
        recordedUrl={recordedUrl}
        recordedFilename={recordedFilename}
        autoDownloaded={autoDownloaded}
        hasAudio={audioSource.type === 'file'}
        error={exportError}
        onStartExport={handleStartExport}
        onStopEarly={handleStopEarly}
        onCancelExport={handleCancelExport}
      />

      {showSplash ? (
        <OpeningSplash onFinish={() => setShowSplash(false)} />
      ) : null}

      <ThemeModal
        open={themeModalOpen}
        onClose={() => setThemeModalOpen(false)}
        themeMode={activeTheme.mode}
        themeId={activeTheme.id}
        onModeChange={handleThemeModeChange}
        onThemeSelect={setThemeId}
      />

      <CloudSyncModal
        open={cloudModalOpen}
        onClose={() => setCloudModalOpen(false)}
        settings={settings}
        lyrics={lyrics}
        activeProjectId={activeCloudProjectId}
        onActiveProjectChange={setActiveCloudProjectId}
        onLoadProject={({ settings: loadedSettings, lyrics: loadedLyrics, projectId }) => {
          setSettings({ ...DEFAULT_SETTINGS, ...loadedSettings });
          setActivePresetId(null);
          setLyrics(loadedLyrics);
          setActiveCloudProjectId(projectId);
        }}
        onImportLyricsFromSheet={(importedLines) => {
          setLyrics(importedLines);
          setActiveTab('lyrics');
        }}
        showToast={showToast}
      />

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-24 left-4 z-50 rounded-lg px-3.5 py-2 text-xs font-medium shadow-xl ring-1 ${
            toast.kind === 'error'
              ? 'bg-red-950/95 text-red-100 ring-red-500/45'
              : 'border border-[var(--ui-accent-ring)] bg-[var(--ui-modal)] text-[var(--ui-text)] ring-[var(--ui-accent-ring)]'
          }`}
        >
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}
