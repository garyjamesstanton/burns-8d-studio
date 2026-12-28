# Trajectories, Automation & Presets

`@burns-8d/trajectories` defines deterministic motion functions and versioned JSON presets (`schemaVersion: 1`).

## Motion Types

| Type | Behavior | Best For |
|---|---|---|
| `static` | Fixed `(x, y, z)` position | Anchored sub-bass, live stage drums |
| `orbit` | Circular or elliptical 360° orbit with optional orbital tilt and BPM sync | Classic 8D mixes, orbiting keys/guitars |
| `figure8` | Lissajous infinity path (`x = r sin(ωt)`, `z = -0.78r sin(2ωt)`) | Sweeping synths, vocal harmonies |
| `pendulum` | Smooth cosine sweep between `startAzimuthDeg` and `endAzimuthDeg` | Rear-arc percussion, subtle front-row sway |
| `helix` | Orbiting azimuth combined with sinusoidal vertical elevation wave | Cinematic 3D vortex effects |
| `breathe` | Radial intimacy pulse (`minRadius` ↔ `maxRadius`) with gentle horizontal sway | Close Billie Eilish-style lead vocals |
| `customPath` | Arc-length parameterized traversal along freehand drawn polylines | Bespoke choreography around the listener |
| `automation` | Time-coded keyframe playback via Catmull-Rom spline interpolation | Live mouse-recorded performance drags |

## Keyframe Simplification

When recording freehand drags during playback or sketching custom paths, raw pointer streams produce hundreds of redundant points. `@burns-8d/trajectories` applies **Ramer-Douglas-Peucker simplification** (`simplifyKeyframes` in 3D+time, `simplifyPolyline3D` in 3D space) to keep trajectories silky smooth and JSON payloads compact.

## Preset JSON Schema (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "id": "my-custom-hall",
  "name": "My Custom Hall",
  "description": "Lead vocal breathes close while harmonies orbit behind.",
  "category": "custom",
  "tags": ["vocal", "hall"],
  "room": {
    "preset": "hall",
    "wetMix": 0.34,
    "earlyReflectionsMix": 0.28,
    "airAbsorption": true,
    "roomSize": 1.15,
    "bassAnchorHz": 110
  },
  "defaultMotion": {
    "type": "orbit",
    "speedHz": 0.09,
    "radius": 2.3
  },
  "roleMappings": {
    "lead_vocals": {
      "gain": 1.05,
      "spreadDeg": 12,
      "motion": { "type": "breathe", "speedHz": 0.07, "minRadius": 0.85, "maxRadius": 1.75, "swayDeg": 30 }
    },
    "backing_vocals": {
      "spreadDeg": 80,
      "motion": { "type": "orbit", "speedHz": 0.055, "radius": 2.7, "direction": -1, "elevationDeg": 14 }
    },
    "bass": {
      "spreadDeg": 4,
      "bassAnchor": true,
      "position": { "x": 0, "y": -0.3, "z": -1.5 },
      "motion": { "type": "static" }
    }
  }
}
```

Use **Save**, **JSON**, and **Import** in the **Presets** tab to share presets freely. Every imported file is validated strictly with `validateSpatialPreset()`.
