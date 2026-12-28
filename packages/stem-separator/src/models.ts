import type { SeparationModelId, StemRole } from '@burns-8d/core';

export interface StemModelSpec {
  id: SeparationModelId;
  label: string;
  shortLabel: string;
  description: string;
  sizeMb: number;
  downloadUrl: string;
  stems: readonly StemRole[];
  architecture: 'htdemucs_dual_io' | 'htdemucs_6s_webgpu' | 'mdx_karaoke';
}

export const SEPARATION_MODELS: Record<SeparationModelId, StemModelSpec> = {
  htdemucs_4s: {
    id: 'htdemucs_4s',
    label: 'HT-Demucs 4-Stem (~181 MB)',
    shortLabel: 'HT-Demucs 4s',
    description:
      'Meta Hybrid Transformer Demucs separating drums, bass, other, and vocals with dual waveform + spectrogram branches.',
    sizeMb: 181,
    downloadUrl: 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/main/htdemucs_embedded.onnx',
    stems: ['drums', 'bass', 'other', 'vocals'],
    architecture: 'htdemucs_dual_io',
  },
  htdemucs_6s: {
    id: 'htdemucs_6s',
    label: 'HT-Demucs 6-Stem WebGPU (~258 MB)',
    shortLabel: 'HT-Demucs 6s',
    description:
      'Constant-folded WebGPU-compatible 6-stem HT-Demucs adding dedicated guitar and piano isolation on top of drums, bass, other, and vocals.',
    sizeMb: 258,
    downloadUrl: 'https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/main/htdemucs_6s.onnx',
    stems: ['drums', 'bass', 'other', 'vocals', 'guitar', 'piano'],
    architecture: 'htdemucs_6s_webgpu',
  },
  mdx_karaoke_2: {
    id: 'mdx_karaoke_2',
    label: 'UVR MDX-Net Karaoke 2 (~50 MB)',
    shortLabel: 'Karaoke Split',
    description:
      'Optional 2nd-stage cascade run on the vocal stem to split Lead Vocal from Backing Harmonies.',
    sizeMb: 50,
    downloadUrl: 'https://huggingface.co/AI4future/RVC/resolve/main/UVR_MDXNET_KARA_2.onnx',
    stems: ['backing_vocals', 'lead_vocals'],
    architecture: 'mdx_karaoke',
  },
};

export const PRIMARY_MODEL_IDS: readonly SeparationModelId[] = ['htdemucs_4s', 'htdemucs_6s'];

export const MDX_KARAOKE_PARAMS = {
  compensate: 1.065,
  mdx_dim_f_set: 2048,
  mdx_dim_t_set: 8,
  mdx_n_fft_scale_set: 5120,
} as const;
