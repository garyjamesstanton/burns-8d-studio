import { defineConfig, defaultClientConditions } from 'vite';

export default defineConfig({
  resolve: {
    // Load onnxruntime-web external WASM runtime from jsDelivr CDN so dist/ never
    // contains the >25 MiB .wasm file that exceeds Cloudflare Pages' asset limit.
    conditions: [...defaultClientConditions, 'onnxruntime-web-use-extern-wasm'],
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web', 'web-audio-separation'],
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
});
