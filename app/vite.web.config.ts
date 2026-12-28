import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/** The website (same screens as the desktop app). `vite build -c vite.server.config.ts` builds the server next to it. */
export default defineConfig({ root: 'src/web', plugins: [react()], build: { outDir: '../../dist/web', emptyOutDir: true, assetsInlineLimit: f => (f.endsWith('.woff2') ? false : undefined) } })
