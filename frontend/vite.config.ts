import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Hash of the inline theme script in index.html. csp.test.ts fails when they drift.
const THEME_SCRIPT_HASH = 'sha256-YB7Fx+kcMy496aaVev4pRo/N1Pi1zX4G57O3jiJ/HW8='

// connect-src follows the build's API and worker origins, so a preview deploy
// pointed at another API is not blocked.
export function buildCsp(env: Record<string, string | undefined>): string {
  const origin = (url: string | undefined, fallback: string) => new URL(url || fallback).origin
  const api = origin(env.VITE_API_URL, 'https://api.gitready.visalan.me')
  const worker = origin(env.VITE_WORKER_URL, 'https://jobs.visalan.me')
  return [
    "default-src 'self'",
    `script-src 'self' '${THEME_SCRIPT_HASH}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://avatars.githubusercontent.com",
    "font-src 'self' data:",
    `connect-src 'self' ${api} ${worker}`,
    "form-action 'self'",
  ].join('; ')
}

// frame-ancestors is ignored in a meta tag, so vercel.json sends it as a header.
function cspPlugin(): Plugin {
  let policy = ''
  return {
    name: 'gitready-csp',
    apply: 'build',
    configResolved(config) {
      policy = buildCsp(loadEnv(config.mode, config.envDir, 'VITE_'))
    },
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), cspPlugin()],
  server: { port: 5173 },
})
