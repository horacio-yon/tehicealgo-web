import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// https://vite.dev/config/
export default defineConfig({
  cacheDir: 'node_modules/.vite-dev',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,

    allowedHosts: ['tehicealgo.test', '.trycloudflare.com'],

    hmr: {
      protocol: 'wss',
      clientPort: 443,
    },

    proxy: {
      '/api': {
        target: 'https://api.tehicealgo.test',
        changeOrigin: true,
        secure: false,
      },

      '/sanctum': {
        target: 'https://api.tehicealgo.test',
        changeOrigin: true,
        secure: false,
      },
    },
  },
})
