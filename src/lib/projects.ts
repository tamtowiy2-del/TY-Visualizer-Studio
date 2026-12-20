import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import type { LyricLine, VisualizerSettings } from '../types/studio';
import { serializeLrc } from '../utils/lrc';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface SavedCloudProject {
  id: string;
  ownerId: string;
  title: string;
  artist: string;
  lrcText: string;
  settings: VisualizerSettings;
  aspectRatio: '16:9' | '9:16' | '1:1';
  visualizerMode: string;
  lyricCount: number;
  spreadsheetId?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

const MAX_TITLE_LEN = 140;
const MAX_ARTIST_LEN = 120;
const MAX_LRC_LEN = 120_000;
const MAX_ID_LEN = 128;

function sanitizeProjectId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, MAX_ID_LEN);
  return cleaned || `proj-${Date.now().toString(36)}`;
}

function sanitizeSettingsSnapshot(settings: VisualizerSettings): VisualizerSettings {
  return {
    ...settings,
    songTitle: (settings.songTitle || '').slice(0, MAX_TITLE_LEN),
    artistName: (settings.artistName || '').slice(0, MAX_ARTIST_LEN),
    watermark: (settings.watermark || '').slice(0, 80),
  };
}

export async function listUserProjects(userId: string): Promise<SavedCloudProject[]> {
  const path = `users/${userId}/projects`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', userId),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SavedCloudProject, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveNewCloudProject(
  userId: string,
  settings: VisualizerSettings,
  lyrics: LyricLine[],
  spreadsheetId?: string
): Promise<string> {
  const projectId = sanitizeProjectId(`proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  const path = `users/${userId}/projects/${projectId}`;
  const safeSettings = sanitizeSettingsSnapshot(settings);
  const title = (safeSettings.songTitle || 'Proyek Tanpa Judul').trim().slice(0, MAX_TITLE_LEN) || 'Proyek Tanpa Judul';
  const lrcText = serializeLrc(lyrics).slice(0, MAX_LRC_LEN);

  const payload: Record<string, unknown> = {
    ownerId: userId,
    title,
    artist: safeSettings.artistName.slice(0, MAX_ARTIST_LEN),
    lrcText,
    settings: safeSettings,
    aspectRatio: safeSettings.aspectRatio,
    visualizerMode: safeSettings.mode.slice(0, 40),
    lyricCount: Math.min(5000, lyrics.length),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (spreadsheetId) {
    payload.spreadsheetId = spreadsheetId.slice(0, MAX_ID_LEN);
  }

  try {
    await setDoc(doc(db, path), payload);
    return projectId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCloudProject(
  userId: string,
  projectId: string,
  settings: VisualizerSettings,
  lyrics: LyricLine[],
  spreadsheetId?: string
): Promise<void> {
  const safeProjectId = sanitizeProjectId(projectId);
  const path = `users/${userId}/projects/${safeProjectId}`;
  const safeSettings = sanitizeSettingsSnapshot(settings);
  const title = (safeSettings.songTitle || 'Proyek Tanpa Judul').trim().slice(0, MAX_TITLE_LEN) || 'Proyek Tanpa Judul';
  const lrcText = serializeLrc(lyrics).slice(0, MAX_LRC_LEN);

  const payload: Record<string, unknown> = {
    title,
    artist: safeSettings.artistName.slice(0, MAX_ARTIST_LEN),
    lrcText,
    settings: safeSettings,
    aspectRatio: safeSettings.aspectRatio,
    visualizerMode: safeSettings.mode.slice(0, 40),
    lyricCount: Math.min(5000, lyrics.length),
    updatedAt: serverTimestamp(),
  };
  if (spreadsheetId) {
    payload.spreadsheetId = spreadsheetId.slice(0, MAX_ID_LEN);
  }

  try {
    await updateDoc(doc(db, path), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCloudProject(userId: string, projectId: string): Promise<void> {
  const safeProjectId = sanitizeProjectId(projectId);
  const path = `users/${userId}/projects/${safeProjectId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
