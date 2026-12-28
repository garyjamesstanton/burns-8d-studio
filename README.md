# Burns 8D Studio

A **100% browser-local modular TypeScript monorepo** for converting music into authentic **binaural 8D spatial audio** — with a local **Projects & Folders Library** (bit-exact 32-bit float stem persistence & auto-restore on refresh), on-device AI stem isolation (**HT-Demucs 4-stem & 6-stem WebGPU** + optional **Lead/Backing vocal split**), an interactive **2D Polar & 3D Perspective Dome soundstage**, freehand path drawing, live automation recording, curated presets (including *Pentatonix Vocal Circle* and *Billie Eilish Whisper Room*), and studio-grade offline WAV/MP3 export.

Zero backend, zero accounts, zero audio uploads. Everything runs and persists locally on your device.

**Live App:** [https://8d-studio.burnshome.uk](https://8d-studio.burnshome.uk)

> **🎧 Listening Tip:** True binaural HRTF localization requires **stereo headphones or earbuds**. Standard speakers blur interaural arrival cues.

---

## Why "8D Audio" Works (Binaural Science)

Viral 8D mixes aren't just left/right stereo panning — they combine three psychoacoustic cues so your brain places sound *outside your head*:

1. **HRTF (Head-Related Transfer Function):** Models **ITD** (microsecond arrival delay between ears), **ILD** (head shadowing at higher frequencies), and **pinna spectral filtering** (front/back & above/below localization).
2. **Externalization (Room Acoustics):** Dry HRTF alone often feels stuck "inside your skull." Decorrelated early wall reflections, distance-linked air-absorption roll-off, and deterministic room reverb push instruments into a real 3D space.
3. **Multi-Stem Choreography:** Keeping **sub-bass (`< 110 Hz`) anchored tightly in mono**, placing drums across the rear arc, floating backing harmonies in a wide halo, and bringing lead vocals intimately close produces the immersive "Pentatonix / Billie Eilish" effect.

---

## Architecture Overview

```mermaid
flowchart LR
  Core["@burns-8d/core\n3D math, types, schemas"]
  Traj["@burns-8d/trajectories\nCurves, automation, presets"]
  Engine["@burns-8d/binaural-engine\nHRTF, crossover, reverb, export"]
  Sep["@burns-8d/stem-separator\nHT-Demucs 4s/6s, Karaoke 2"]
  UI["@burns-8d/soundstage-ui\n2D Polar & 3D Dome Canvas"]
  Web["apps/web\nBurns 8D Studio App"]

  Core --> Traj
  Core --> Engine
  Core --> Sep
  Core --> UI
  Traj --> Engine
  Traj --> UI
  Traj --> Web
  Engine --> Web
  Sep --> Web
  UI --> Web
```

### Packages

| Package | Path | Responsibility |
|---|---|---|
| [`@burns-8d/core`](packages/core/README.md) | `packages/core` | Zero-dependency 3D math, right-handed Web Audio coordinates, domain types, and schema v1 preset validation. |
| [`@burns-8d/trajectories`](packages/trajectories/README.md) | `packages/trajectories` | 8 motion evaluators (`orbit`, `figure8`, `pendulum`, `helix`, `breathe`, `customPath`, `automation`, `static`), Catmull-Rom keyframe playback, RDP simplification, and 6 built-in presets. |
| [`@burns-8d/binaural-engine`](packages/binaural-engine/README.md) | `packages/binaural-engine` | Shared live/offline Web Audio HRTF graph, dual-panner stereo spread, 4th-order Linkwitz-Riley sub-bass crossover, deterministic room IR synthesis, offline WAV/MP3 exporter, and 5-stem demo synth. |
| [`@burns-8d/stem-separator`](packages/stem-separator/README.md) | `packages/stem-separator` | Browser-local ONNX Runtime Web AI stem separation (`htdemucs_4s`, `htdemucs_6s` WebGPU, optional `mdx_karaoke_2` lead/backing split), IndexedDB resumable checkpoints, Cache API model storage, and multi-track importer. |
| [`@burns-8d/soundstage-ui`](packages/soundstage-ui/README.md) | `packages/soundstage-ui` | Interactive HiDPI Canvas component with 2D Polar & 3D Perspective Dome views, RMS pulsing halos, elevation drop-lines, stereo spread wedges, and freehand path drawing. |
| `@burns-8d/web` | `apps/web` | Complete zero-backend Vite + TypeScript studio web app ready for Cloudflare Pages. |

---

## Detailed Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Monorepo dependency graph, live/offline parity, and browser storage design.
- [`docs/BINAURAL_DSP.md`](docs/BINAURAL_DSP.md) — HRTF stereo spread math, Linkwitz-Riley crossover, procedural reverb IRs, air absorption, and TPDF dithering.
- [`docs/STEM_SEPARATION.md`](docs/STEM_SEPARATION.md) — HT-Demucs 4s/6s WebGPU ONNX models, Karaoke 2 vocal cascade, checkpointing, and a cappella separation trade-offs.
- [`docs/TRAJECTORIES_AND_PRESETS.md`](docs/TRAJECTORIES_AND_PRESETS.md) — Coordinate system, curve equations, automation smoothing, and Preset JSON schema v1.
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — Zero-cost Cloudflare Pages deployment, COOP/COEP headers, and the extern ONNX WASM build setup.

---

## Quick Start

Requires **Node.js 18+** (tested on Node 22).

```bash
npm install
npm run build
npm run dev
```

Open the local URL printed by Vite and click **Try 5-Stem Demo** to audition the full multi-stem binaural stage immediately — no audio file required!

### Common Commands

| Command | Action |
|---|---|
| `npm run dev` | Starts the `@burns-8d/web` Vite dev server with COOP/COEP headers. |
| `npm run build` | Builds all 5 library packages in topological order, then bundles `apps/web/dist`. |
| `npm run typecheck` | Runs strict TypeScript checks across every workspace. |
| `npm test` | Runs Vitest unit tests across `core`, `trajectories`, `binaural-engine`, and `stem-separator`. |

---

## Built-In Spatial Presets

1. **Classic 8D Concert Hall** — Smooth slow 360° orbit with lush hall reverb and anchored sub-bass.
2. **Pentatonix Vocal Circle** — Close breathing lead vocal in front with wide counter-orbiting backing harmonies behind you.
3. **Billie Eilish Whisper Room** — Dark intimate studio acoustics with close-up sweeping vocals and centered sub-bass.
4. **Live Stage Front Row** — Natural realistic concert stage placement with gentle organic sway.
5. **Counter-Orbit Vortex** — High-energy 3D helical counter-orbits inside a spacious cathedral.
6. **Intimate Studio Surround** — Subtle, non-fatiguing dry-forward surround bubble for long listening sessions.

---

## Credits & License

- **MIT License** — see [`LICENSE`](LICENSE).
- AI stem separation builds on Meta's **HT-Demucs** (MIT), WebGPU constant-folded exports from `kramp/htdemucs-6s-webgpu-onnx` and `timcsy/demucs-web-onnx`, and UVR's `UVR_MDXNET_KARA_2` via `web-audio-separation`.
- MP3 encoding uses `@breezystack/lamejs`.
