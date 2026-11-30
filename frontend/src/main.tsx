import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics, type BeforeSendEvent } from '@vercel/analytics/react'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import '@fontsource/ibm-plex-serif/500.css'
import '@fontsource/inter-tight/600.css'
import './index.css'
import App from './App.tsx'

// Repo names can be private, so they never reach analytics.
function hideRepo(event: BeforeSendEvent) {
  const url = new URL(event.url)
  url.pathname = url.pathname.replace(/^\/r\/.*/, '/r/[repo]')
  return { ...event, url: url.toString() }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <Analytics beforeSend={hideRepo} />
  </StrictMode>,
)
