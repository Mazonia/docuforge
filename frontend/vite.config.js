import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// Stylesheets in <head> hold back the first paint. Load the built CSS right after the
// loading screen instead, so that screen shows at once and covers the page until it is ready.
const bootFirst = () => ({
  name: 'boot-first',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const css = []
      const page = html.replace(/[ \t]*<link rel="stylesheet"[^>]*href="[^"]*assets\/[^>]*>\n?/g, (tag) => {
        css.push(tag.trim())
        return ''
      })
      return page.replace('<!-- /boot -->', () => ['<!-- /boot -->', ...css].join('\n    '))
    },
  },
})

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    bootFirst(),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: '../backend/static',
    emptyOutDir: true,
    rollupOptions: { input: { main: 'index.html', story: 'story.html' } },
  },
})
