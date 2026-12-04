import { mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { createServer } from 'vite'

export async function createBrowserViteServer(context, options) {
  // Concurrent servers must not replace each other's optimized dependency chunks.
  const cacheDir = await mkdtemp(
    fileURLToPath(new URL('../node_modules/.vite-browser-', import.meta.url)),
  )
  let server
  context.after(async () => {
    try {
      await server?.close()
    } finally {
      await rm(cacheDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  })
  server = await createServer({
    ...options,
    configFile: false,
    envDir: false,
    cacheDir,
    plugins: [vue(), ...(options.plugins ?? [])],
    resolve: {
      ...options.resolve,
      alias: {
        '@': fileURLToPath(new URL('../src', import.meta.url)),
        ...options.resolve?.alias,
      },
    },
    server: { ...options.server, hmr: false },
  })
  return server
}
