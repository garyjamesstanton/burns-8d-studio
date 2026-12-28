# Binaural DSP Reference

This document details every audio processing stage inside `@burns-8d/binaural-engine`.

## 1. Right-Handed Coordinate Convention

Following the Web Audio API specification:
- **Listener:** Fixed at `(0, 0, 0)` facing `-Z` (`forward = (0, 0, -1)`, `up = (0, 1, 0)`).
- **Azimuth (`azimuthDeg`):** `0°` = straight ahead (`-Z`), `+90°` = right (`+X`), `-90°` = left (`-X`), `±180°` = directly behind (`+Z`).
- **Elevation (`elevationDeg`):** Positive tilts above ear level (`+Y`); negative tilts below (`-Y`).

Conversion from spherical `(az, el, r)`:

$$x = r \cos(\text{el}) \sin(\text{az}), \quad y = r \sin(\text{el}), \quad z = -r \cos(\text{el}) \cos(\text{az})$$

## 2. Sub-Bass Anchor Crossover (4th-Order Linkwitz-Riley)

Orbiting sub-bass (`< 110 Hz`) sounds hollow and disorienting on headphones because low frequencies have long wavelengths relative to head width and drive physical punch. When `stem.bassAnchor` is enabled:
- **Low band (mono center):** Two cascaded 2nd-order Butterworth `lowpass` `BiquadFilterNode`s (`Q = √0.5`, `-24 dB/oct` slope) route directly to `master.bassAnchorBus` bypassing the HRTF panners.
- **High band (spatialized):** Two cascaded 2nd-order Butterworth `highpass` `BiquadFilterNode`s (`Q = √0.5`) feed the HRTF spatializer.

The crossover frequency defaults to `110 Hz` and is adjustable from `60 Hz` to `180 Hz`.

## 3. Dual-Sub-Source Stereo Spread

Feeding a stereo stem directly into a single `PannerNode` collapses its stereo width to a point source. Instead, each stem splits via `ChannelSplitterNode(2)`:
- **Left channel** routes to `pannerL` positioned at `(az - spreadDeg / 2, el, r)`.
- **Right channel** routes to `pannerR` positioned at `(az + spreadDeg / 2, el, r)`.

Setting `spreadDeg = 0°` produces a laser-focused point source (great for intimate lead vocals or bass). Setting `spreadDeg = 75°–90°` creates a wide enveloping halo (ideal for backing harmonies, Rhodes piano, and synth pads).

## 4. Distance-Linked Air Absorption & Wet Send

For realistic depth cues, moving a sound farther from the listener:
1. Gently rolls off high frequencies via a lowpass `BiquadFilterNode`:
   $$f_c(r) = \text{clamp}\left(20000 \cdot e^{-0.2 \cdot \max(0, r - 0.85)},\; 2200,\; 20000\right)\text{ Hz}$$
2. Increases the send level to the shared Room Acoustics bus:
   $$g_{\text{wet}}(r) = \text{clamp}\left(0.18 + 0.14 \cdot \max(0, r - 0.6),\; 0.15,\; 0.95\right)$$

## 5. Deterministic Procedural Room Acoustics

Rather than shipping megabytes of external WAV impulse responses, `generateProceduralRoomIR()` synthesizes stereo room IRs deterministically using a seeded Mulberry32 PRNG:
- **Early reflection taps:** Decorrelated left/right impulse spikes modeling initial wall bounces for instant out-of-head externalization.
- **Diffuse damped tail:** Exponentially decaying noise filtered through a progressive one-pole lowpass so high frequencies decay faster than lows (matching real acoustic rooms).
- **Profiles:** `studio` (0.72s), `club` (1.35s), `hall` (2.35s), `cathedral` (4.10s), and `open_air` (0.45s).

## 6. Master Protection & Export Formats

- **Protective Limiter:** `DynamicsCompressorNode` (`threshold: -1.5 dB`, `knee: 3 dB`, `ratio: 12:1`, `attack: 2 ms`, `release: 80 ms`) prevents constructive clipping when multiple orbiting stems and reverb tails sum.
- **WAV 24-bit PCM:** Lossless 144 dB dynamic range studio standard (default).
- **WAV 32-bit IEEE Float:** Full floating-point master with zero peak scaling.
- **WAV 16-bit PCM:** CD-compatible output using **Triangular PDF (TPDF) dithering** to eliminate low-level quantization distortion.
- **MP3 320 kbps:** Maximum CBR bitrate via `@breezystack/lamejs` from TPDF-dithered PCM.
