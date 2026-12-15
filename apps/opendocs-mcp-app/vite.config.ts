import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import path from 'path'

// One self-contained app.html, embedded into the Go binary (server/mcpui) and
// served as the MCP App resource. Shared components resolve to source, like
// opendocs-ui.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  resolve: {
    alias: {
      '@openplan/shared':      path.resolve(__dirname, '../../packages/shared/src/index.ts'),
      '@openplan/annotations': path.resolve(__dirname, '../../packages/annotations/src/index.ts'),
      '@openplan/toolbar':     path.resolve(__dirname, '../../packages/toolbar/src/index.ts'),
    },
  },
  build: {
    outDir: '../cli/internal/opendocs/server/mcpui',
    emptyOutDir: false, // keep the tracked .gitkeep
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 4000,
  },
})
