import {
  inferStemRoleFromFilename,
  STEM_ROLE_COLORS,
  type StemRole,
} from '@burns-8d/core';

export interface ImportedStemTrack {
  id: string;
  name: string;
  filename: string;
  role: StemRole;
  color: string;
  buffer: AudioBuffer;
}

function cleanDisplayName(filename: string): string {
  return filename
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim() || 'Stem';
}

/**
 * Decodes one or more user-selected audio files (stems / multitracks) locally,
 * inferring role & color from each filename.
 */
export async function importMultiTrackFiles(
  files: File[],
  audioCtx: BaseAudioContext
): Promise<ImportedStemTrack[]> {
  const imported: ImportedStemTrack[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const arrayBuf = await file.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
    const role = files.length === 1 ? 'full_mix' : inferStemRoleFromFilename(file.name);
    imported.push({
      id: `stem-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanDisplayName(file.name),
      filename: file.name,
      role,
      color: STEM_ROLE_COLORS[role],
      buffer: decoded,
    });
  }

  return imported;
}
