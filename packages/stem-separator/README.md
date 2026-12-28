# `@burns-8d/stem-separator`

100% browser-local AI source separation & multitrack importer for **Burns 8D Studio**.

## Supported Models

| Model ID | Stems | Size | Backend |
|---|---|---|---|
| `htdemucs_4s` | `drums`, `bass`, `other`, `vocals` | ~181 MB | WebGPU / Multi-Thread WASM |
| `htdemucs_6s` | `drums`, `bass`, `other`, `vocals`, `guitar`, `piano` | ~258 MB | WebGPU (constant-folded) / WASM |
| `mdx_karaoke_2` | Splits `vocals` → `lead_vocals` + `backing_vocals` | ~50 MB | `web-audio-separation` MDX-Net |

## Features

- **Resumable Checkpointing:** Saves completed 32-bit float chunks in IndexedDB (`burns-8d-checkpoints`) so long jobs can be paused and resumed across page reloads.
- **Cache API Persistence:** Downloaded ONNX models are stored locally (`burns-8d-models`) with streaming MB / % progress and cache clearing utilities.
- **Multi-Track Importer:** Drag in pre-split multitracks/stems directly with automatic role and color inference (`importMultiTrackFiles`).
