import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { articles, docPath } from './src/docs.ts'

const routes = new Set(['/pricing', ...articles.map(article => docPath(article.slug))])

export default defineConfig({
  plugins: [react(), tailwind(), {
    name: 'kata-home-dev-routes',
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        const path = request.url?.split('?')[0].replace(/\/$/, '')
        if (path && routes.has(path)) request.url = '/index.html'
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, _response, next) => {
        const [path, query] = (request.url ?? '').split(/\?(.*)/s)
        if (routes.has(path)) request.url = `${path}/${query ? `?${query}` : ''}`
        next()
      })
    },
  }],
  publicDir: fileURLToPath(new URL('../public', import.meta.url)),
  server: { fs: { allow: ['..'] } },
  appType: 'mpa',
})
