# `@burns-8d/binaural-engine`

Web Audio HRTF spatializer providing live-to-offline parity for **Burns 8D Studio**.

## Architecture

Every stem passes through the exact same DSP graph in both real-time `AudioContext` and `OfflineAudioContext`:

1. Input `GainNode` (level + mute/solo) with parallel lossless **A/B Bypass** tap.
2. Optional **4th-order Linkwitz-Riley Sub-Bass Anchor Crossover** (default `110 Hz`) keeping sub-bass tight and centered in mono.
3. **Dual-Sub-Source Stereo Spread HRTF Spatializer** (`ChannelSplitterNode(2)` → virtual Left/Right `PannerNode`s with `panningModel: 'HRTF'`).
4. **Distance-linked Air Absorption Filter** (gentle lowpass roll-off scaling smoothly with distance).
5. **Distance-linked Wet Send** into a shared **Room Acoustics Bus** (decorrelated early reflections + deterministic procedural `ConvolverNode` reverb).
6. Soft ceiling **protective limiter** (`-1.5 dB` threshold, `12:1`).

## Key Exports

- `BinauralAudioEngine` — real-time playback, scheduling, live A/B bypass, RMS metering
- `buildSpatialMasterGraph`, `buildStemSpatialChain` — shared DSP graph builder
- `generateProceduralRoomIR`, `createRoomIrAudioBuffer`, `ROOM_PRESET_LIST` — deterministic room IRs
- `renderSpatialMixOffline`, `exportSpatialAudio` — `wav24`, `wav32f`, `wav16`, and `mp3` (320 kbps)
- `generateDemoStemData`, `createDemoStemBuffers` — instant 5-stem musical demo
