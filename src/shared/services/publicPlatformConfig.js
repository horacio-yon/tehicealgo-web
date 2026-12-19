import { api } from '@/core/api.js'

export const publicPlatformConfigService = {
  get: () => api('/api/v1/public/platform-config', { cache: 'no-store' }),
}
