# Architecture

Burns 8D Studio is organized as a **strictly layered TypeScript monorepo** using npm workspaces. Each package has a single clear responsibility and can be consumed independently outside the web app.

## Package Dependency Graph

```text
@burns-8d/core              (zero dependencies)
   ├── @burns-8d/trajectories
   ├── @burns-8d/binaural-engine  (depends on core, trajectories, @breezystack/lamejs)
   ├── @burns-8d/stem-separator   (depends on core, onnxruntime-web, web-audio-separation)
   └── @burns-8d/soundstage-ui    (depends on core, trajectories)

apps/web (@burns-8d/web)          (integrates all 5 packages into the browser Studio UI)
```

### Build Order

`npm run build` executes in topological order:
1. `@burns-8d/core`
2. `@burns-8d/trajectories`
3. `@burns-8d/binaural-engine`
4. `@burns-8d/stem-separator`
5. `@burns-8d/soundstage-ui`
6. `@burns-8d/web`

## Live-to-Offline DSP Parity

A common failure in browser audio tools is that the exported WAV sounds different from the live preview. Burns 8D Studio avoids this by sharing a single graph factory (`packages/binaural-engine/src/graph.ts`):

- `buildSpatialMasterGraph(ctx, room)`
- `buildStemSpatialChain(ctx, master, stem, room, includeAnalyser)`

Both `BinauralAudioEngine` (using `AudioContext`) and `renderSpatialMixOffline` (using `OfflineAudioContext`) invoke these exact functions. Because `OfflineAudioContext` runs native browser C++ HRTF convolution and `ConvolverNode` processing identically to real-time playback, the exported file matches what you heard while mixing.

## Local-Only Storage Model

All persistence happens on the user's device:

| Store | Name | Purpose |
|---|---|---|
| IndexedDB | `burns-8d-studio` | Custom user-saved presets (`customPresets`) and latest spatial project manifest (`appState`). |
| IndexedDB | `burns-8d-checkpoints` | Completed 32-bit float stem separation chunks (`chunks`) and job metadata (`jobs`) for pause/resume. |
| Cache API | `burns-8d-models` | Downloaded ONNX neural network weights cached after first use. |
