import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src/renderer', import.meta.url)),
      '@shared': fileURLToPath(new URL('./src/shared', import.meta.url))
    }
  },
  test: {
    include: ['src/shared/**/*.test.ts', 'src/renderer/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node'
  }
})
