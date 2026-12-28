import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  // Two main-process entries: the app itself and the voice (Whisper) worker thread.
  main: { build: { rollupOptions: { input: { index: resolve(__dirname, 'src/main/index.ts'), voiceWorker: resolve(__dirname, 'src/main/voiceWorker.ts') } } } },
  preload: {},
  renderer: { plugins: [react()], build: { assetsInlineLimit: f => (f.endsWith('.woff2') ? false : undefined) } }      // fonts stay files: the page may not load data: fonts
})
