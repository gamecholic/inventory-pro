import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Renderer dev server (`npm run dev:renderer`). Serves the UI with HMR and
// proxies /api to a running Blood backend (PORT, default 5178). Not used for
// packaging; `npm run build:web` builds the static site the Blood exe serves.
export default defineConfig({
  root: 'src/renderer',
  resolve: {
    alias: {
      '@': resolve('src/renderer'),
      '@shared': resolve('src/shared')
    }
  },
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        // Point at the port the Blood backend is listening on.
        target: `http://127.0.0.1:${process.env.PORT ?? 5178}`,
        changeOrigin: true
      }
    }
  }
})
