# AI Stem Separation & Multi-Track Import

Burns 8D Studio runs neural audio source separation **100% inside the browser** using `onnxruntime-web` (WebGPU when supported, automatic fallback to multi-threaded WASM CPU).

## Model Catalog

| Model ID | Source | Size | Output Stems | Notes |
|---|---|---|---|---|
| `htdemucs_4s` | `timcsy/demucs-web-onnx` (`htdemucs_embedded.onnx`) | ~181 MB | `drums`, `bass`, `other`, `vocals` | Dual waveform + complex spectrogram I/O with JS STFT/iSTFT. |
| `htdemucs_6s` | `kramp/htdemucs-6s-webgpu-onnx` (`htdemucs_6s.onnx`) | ~258 MB | `drums`, `bass`, `other`, `vocals`, `guitar`, `piano` | Constant-folded MIT ONNX export compatible with WebGPU (`mix [1,2,343980] → stems [1,6,2,343980]`). |
| `mdx_karaoke_2` | `AI4future/RVC` (`UVR_MDXNET_KARA_2.onnx`) | ~50 MB | `lead_vocals`, `backing_vocals` | Optional 2nd-stage cascade run on the separated `vocals` stem via `web-audio-separation`. |

## Overlap-Add Chunking & Resumability

1. Input audio is resampled to stereo **44.1 kHz** using `OfflineAudioContext`.
2. Long tracks are split into **7.8-second segments** (`343,980` samples) with either **25% overlap** (`balanced`) or **50% overlap** (`high` fidelity).
3. As each chunk finishes, its raw 32-bit float stem waveforms are saved to IndexedDB (`burns-8d-checkpoints`).
4. Clicking **Pause** aborts cleanly after saving the current chunk; clicking **Resume** skips already-completed chunks and continues where it left off.
5. Triangular crossfade windows stitch chunks seamlessly back into full-length `AudioBuffer` stems.

## Caching & Privacy

- Audio never leaves your device.
- Model weights download once from Hugging Face and persist inside the browser Cache API (`burns-8d-models`). You can inspect cached size and clear models anytime from the **AI Stems** tab.

## Honest Note on Multi-Voice A Cappella

Browser AI excels at separating instrument families (`drums`, `bass`, `guitar`, `piano`, `other`, `lead_vocals`, and `backing_vocals`). Separating 5 simultaneous human singers from a single mixed stereo MP3 (e.g. a Pentatonix track) into 5 individual isolated vocal tracks is not currently achievable with single-pass browser models. For per-singer control, use **Import Stems** to drag in multitrack WAV/FLAC files directly — filenames are automatically parsed to assign roles and colors.
