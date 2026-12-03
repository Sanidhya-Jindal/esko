// Shared page chrome from the Greenlit design: glass top bar that sits on the green texture header.
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <span style={{ width: size, height: size, borderRadius: 8, background: 'linear-gradient(180deg,#FFFFFF,#E4EFE8)', boxShadow: 'inset 0 1px 0 #FFFFFF, 0 4px 12px -3px rgba(0,0,0,.45)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#17603F" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
    </span>
  )
}

export function TopBar({ route }: { route: string }) {
  const link = (href: string, label: string, on: boolean) =>
    <a className="nl" href={href} aria-current={on ? 'page' : undefined}>{label}</a>
  return (
    <div className="no-print" style={{ position: 'absolute', top: 14, left: 0, right: 0, zIndex: 30, padding: '0 20px', pointerEvents: 'none' }}>
      <header className="gnav" style={{ pointerEvents: 'auto', maxWidth: 1180, margin: '0 auto', height: 58, display: 'flex', alignItems: 'center', gap: 12, padding: '0 10px 0 14px', borderRadius: 16 }}>
        <a href="#/" style={{ flex: '1 1 0', minWidth: 'max-content', display: 'inline-flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: '#FFFFFF' }}>
          <Mark />
          <span className="max-sm:hidden" style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.025em' }}>Greenlit</span>
        </a>
        <nav aria-label="Main" style={{ display: 'flex', gap: 2, whiteSpace: 'nowrap' }}>
          {link('#/', 'New check', route === '/' || route.startsWith('/run'))}
          {link('#/history', 'History', route === '/history')}
          {link('#/rules', 'Rulebooks', route.startsWith('/rules'))}
        </nav>
        <div className="max-md:hidden!" style={{ flex: '1 1 0', minWidth: 'max-content', display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9, height: 38, padding: '0 12px 0 5px', borderRadius: 11, background: 'rgba(255,255,255,.12)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.18)', fontSize: 13, fontWeight: 500, color: '#FFFFFF' }}>
            <span style={{ width: 28, height: 28, borderRadius: 8, background: 'linear-gradient(135deg,#8B6CC9,#4B3480)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: '#FFFFFF' }}>D</span>
            Dancing Fish
          </span>
        </div>
      </header>
    </div>
  )
}
