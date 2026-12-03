import { useEffect, useState } from 'react'
import Home from './Home'
import Workspace from './Workspace'
import Rules from './Rules'
import ReportView from './Report'

export const go = (hash: string) => { window.location.hash = hash }

function useRoute() {
  const [h, setH] = useState(window.location.hash.slice(1) || '/')
  useEffect(() => {
    const on = () => setH(window.location.hash.slice(1) || '/')
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return h
}

export function Logo() {
  return (
    <a href="#/" className="flex items-center gap-2.5" aria-label="Greenlit home" style={{ textDecoration: 'none' }}>
      <span style={{ width: 28, height: 28, borderRadius: 8, background: 'linear-gradient(180deg,#26724F,#185338)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </span>
      <span style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.025em', color: '#0A0A0A' }}>Greenlit</span>
    </a>
  )
}

export default function App() {
  const route = useRoute()
  const run = route.match(/^\/run\/([\w-]+)/)
  const rep = route.match(/^\/report\/([\w-]+)/)
  if (rep) return <ReportView id={rep[1]} />
  return (
    <div className="relative flex h-full flex-col">
      <main className="min-h-0 flex-1">
        {run ? <Workspace key={run[1]} id={run[1]} /> :
          route.startsWith('/rules') ? <Rules /> :
            <Home history={route === '/history'} />}
      </main>
    </div>
  )
}
