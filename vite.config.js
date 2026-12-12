import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  absolutePublicUrl,
  buildPublicSitemapXml,
  localizedPublicPath,
  normalizePublicSiteOrigin,
  PUBLIC_SEO_CONTENT,
  PUBLIC_SEO_PAGES,
  SPA_NOINDEX_ROUTE_PATHS,
  buildSpaNoindexHeaders,
} from './src/core/publicSeo.js'

function publicSeoArtifacts(siteOrigin) {
  let outputDirectory

  function localizedHtml(baseHtml, page, language, includeAlternates) {
    const copy = PUBLIC_SEO_CONTENT[language]
    const path = localizedPublicPath(language, page)
    const canonical = `<link rel="canonical" href="${absolutePublicUrl(siteOrigin, path)}" data-public-seo="canonical" />`
    const languageLinks = includeAlternates
      ? ['es', 'en']
          .map((alternate) => {
            const href = absolutePublicUrl(siteOrigin, localizedPublicPath(alternate, page))
            return `<link rel="alternate" hreflang="${alternate}" href="${href}" data-public-seo="alternate-${alternate}" />`
          })
          .join('\n    ')
      : ''

    return baseHtml
      .replace(/(<html\b[^>]*\blang=)["'][^"']*["']/i, `$1"${language}"`)
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${copy.title}</title>`)
      .replace(
        /<meta\s+name=["']description["']\s+content=["'][^"']*["']\s*\/>/i,
        `<meta name="description" content="${copy.description}" data-public-seo="description" />`,
      )
      .replace('</head>', [canonical, languageLinks].filter(Boolean).join('\n    ') + '\n  </head>')
  }

  function noindexHtml(baseHtml) {
    return baseHtml.replace(
      '</head>',
      '<meta name="robots" content="noindex, follow" data-public-seo="robots" />\n  </head>',
    )
  }

  return {
    name: 'public-seo-artifacts',
    apply: 'build',
    configResolved(config) {
      outputDirectory = resolve(config.root, config.build.outDir)
    },
    async closeBundle() {
      const baseHtmlPath = join(outputDirectory, 'index.html')
      const baseHtml = await readFile(baseHtmlPath, 'utf8')
      await writeFile(baseHtmlPath, localizedHtml(baseHtml, 'home', 'es', false))

      for (const page of ['catalog', 'pricing']) {
        const legacyFile = join(outputDirectory, `${page}/index.html`)
        await mkdir(resolve(legacyFile, '..'), { recursive: true })
        await writeFile(legacyFile, localizedHtml(baseHtml, page, 'es', false))
      }

      for (const page of PUBLIC_SEO_PAGES) {
        for (const language of ['es', 'en']) {
          const path = localizedPublicPath(language, page)
          const localizedFile = join(outputDirectory, `${path.slice(1)}/index.html`)
          await mkdir(resolve(localizedFile, '..'), { recursive: true })
          await writeFile(localizedFile, localizedHtml(baseHtml, page, language, true))
        }
      }

      for (const path of SPA_NOINDEX_ROUTE_PATHS) {
        const routeFile = join(outputDirectory, `${path.slice(1)}/index.html`)
        await mkdir(resolve(routeFile, '..'), { recursive: true })
        await writeFile(routeFile, noindexHtml(baseHtml))
      }

      await Promise.all([
        writeFile(join(outputDirectory, 'sitemap.xml'), buildPublicSitemapXml(siteOrigin)),
        writeFile(join(outputDirectory, '_headers'), buildSpaNoindexHeaders()),
        writeFile(
          join(outputDirectory, 'robots.txt'),
          `User-agent: *\nDisallow:\nSitemap: ${siteOrigin}/sitemap.xml\n`,
        ),
      ])
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const rawPublicSiteUrl = env.VITE_PUBLIC_SITE_URL?.trim()
  const publicSiteOrigin = rawPublicSiteUrl ? normalizePublicSiteOrigin(rawPublicSiteUrl) : null
  if (rawPublicSiteUrl && !publicSiteOrigin) {
    throw new Error('VITE_PUBLIC_SITE_URL must be an HTTP(S) origin without a path or credentials.')
  }
  if (command === 'build' && !publicSiteOrigin) {
    throw new Error(
      'Set VITE_PUBLIC_SITE_URL to the public HTTP(S) origin before building the frontend.',
    )
  }
  if (command === 'build' && mode === 'production' && publicSiteOrigin) {
    const publicSiteUrl = new URL(publicSiteOrigin)
    if (
      publicSiteUrl.protocol !== 'https:' ||
      /(^|\.)(?:localhost|test|invalid)$|(^|\.)example\.(?:com|net|org)$/i.test(
        publicSiteUrl.hostname,
      )
    ) {
      throw new Error(
        'Production builds require the definitive public HTTPS origin in VITE_PUBLIC_SITE_URL.',
      )
    }
  }

  return {
    cacheDir: 'node_modules/.vite-dev',
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    plugins: [vue(), publicSeoArtifacts(publicSiteOrigin)],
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
  }
})
