# `@burns-8d/core`

Zero-dependency TypeScript foundation for **Burns 8D Studio**: right-handed Web Audio 3D math, coordinate conversions, domain types, role metadata, and versioned preset/project JSON validation.

## Key Exports

- **Math:** `sphericalToCartesian`, `cartesianToSpherical`, `clamp`, `lerp`, `lerpVec3`, `distanceVec3`, `normalizeAngleDeg`, `seededPrng`
- **Types:** `Vec3`, `SphericalCoord`, `StemRole`, `MotionType`, `MotionConfig`, `StemSpatialConfig`, `RoomAcousticsConfig`, `SpatialPreset`, `SpatialProjectManifest`, `ExportFormat`
- **Defaults:** `createDefaultMotion`, `createDefaultRoomAcoustics`, `STEM_ROLE_COLORS`, `STEM_ROLE_LABELS`
- **Schemas:** `validateSpatialPreset`, `serializePreset`, `parsePresetJson`, `inferStemRoleFromFilename`

## Usage

```ts
import { sphericalToCartesian, parsePresetJson } from '@burns-8d/core';

const frontRight = sphericalToCartesian({ azimuthDeg: 45, elevationDeg: 10, radius: 2.5 });
const parsed = parsePresetJson(rawJson);
```
