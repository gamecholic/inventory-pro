import type { AppApi } from '@/domain/api-surface'

declare global {
  interface Window {
    api: AppApi
  }
}

export {}
