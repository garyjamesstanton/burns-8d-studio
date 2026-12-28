# Deployment Guide (Cloudflare Pages — Free Tier)

Burns 8D Studio compiles to pure static assets inside `apps/web/dist`, so it deploys cleanly on **Cloudflare Pages Free Tier** ($0/month, unlimited static requests and bandwidth).

## Build Settings

- **Production branch:** `main`
- **Build command:** `npm run build`
- **Build output directory:** `apps/web/dist`

## Two Critical Static-Hosting Details

### 1. Cross-Origin Isolation (`apps/web/public/_headers`)

```text
/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
```

These headers enable `crossOriginIsolated` and `SharedArrayBuffer` in modern browsers, letting `onnxruntime-web` run **multi-threaded CPU WASM** (4–8× faster than single-threaded) on devices without WebGPU.

### 2. Cloudflare Pages 25 MiB File Limit (`apps/web/vite.config.ts`)

`onnxruntime-web` ships a >25 MiB `.wasm` binary inside `node_modules`. Bundling it into `dist/assets/` would fail Cloudflare Pages' 25 MiB per-file limit. Enabling the export condition:

```ts
resolve: {
  conditions: [...defaultClientConditions, 'onnxruntime-web-use-extern-wasm'],
}
```

forces Vite to emit the lightweight external loader instead, fetching the WASM runtime from jsDelivr CDN (which serves `Cross-Origin-Resource-Policy: cross-origin` compatible with COEP).

## Local Preview Verification

Before deploying, verify both bundle size and isolation headers locally:

```bash
npm run build
find apps/web/dist -type f -size +20M   # Must return empty
cat apps/web/dist/_headers              # Confirm COOP/COEP headers are present
npm run preview
```
