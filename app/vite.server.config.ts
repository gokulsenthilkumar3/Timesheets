import { defineConfig } from 'vite'

export default defineConfig({ build: { ssr: 'src/server/index.ts', outDir: 'dist/server', emptyOutDir: true, target: 'node24' }, ssr: { noExternal: true } })
