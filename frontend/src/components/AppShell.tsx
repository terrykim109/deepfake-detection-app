import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAppState } from '../state/AppState'
import { AccountMenu } from './AccountMenu'
import { SettingsMenu } from './SettingsMenu'

/* The logo has no background, so the dark theme swaps in the version
   with a white wordmark (layout.css) */
export const Logo: React.FC<{ to?: string }> = ({ to = '/' }) => (
  <Link className="app-logo" to={to} aria-label="Deepfake Detection home">
    <img className="app-logo__light" src="/assets/logo-teal.png" alt="Deepfake Detection" />
    <img className="app-logo__dark" src="/assets/logo-teal-dark.png" alt="Deepfake Detection" />
  </Link>
)

const HOME_PATHS = ['/home']
const ANALYZE_PATHS = ['/upload', '/results']
const HISTORY_PATHS = ['/history', '/result/']
const LEARN_PATHS = ['/learn', '/spot-the-difference', '/check-your-photo']
const LEARN_PATHS = ['/learn', '/spot-the-difference']
const ABOUT_PATHS = ['/about-us']

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { isAdmin } = useAppState()
  const [learnOpen, setLearnOpen] = React.useState(false)
  const learnButton = React.useRef<HTMLButtonElement>(null)

  const homeActive = HOME_PATHS.some((p) => pathname.startsWith(p))
  const analyzeActive = ANALYZE_PATHS.some((p) => pathname.startsWith(p))
  const historyActive = HISTORY_PATHS.some((p) => pathname.startsWith(p))
  const learnActive = LEARN_PATHS.some((p) => pathname.startsWith(p))
  const aboutActive = ABOUT_PATHS.some((p) => pathname.startsWith(p))
  const dashboardActive = pathname.startsWith('/dashboard')

  return (
    <div className="ui-container">
      <header className="app-header">
        <Logo to="/home" />
        <div className="app-header__actions">
          <SettingsMenu />
          <AccountMenu />
        </div>
      </header>

      <nav className="nav-bar" aria-label="Main">
        <button
          type="button"
          className="nav-tab"
          aria-current={homeActive ? 'page' : undefined}
          onClick={() => navigate('/home')}
        >
          Home
        </button>
        <button
          type="button"
          className="nav-tab"
          aria-current={analyzeActive ? 'page' : undefined}
          onClick={() => navigate('/upload')}
        >
          Analyze
        </button>
        <button
          type="button"
          className="nav-tab"
          aria-current={historyActive ? 'page' : undefined}
          onClick={() => navigate('/history')}
        >
          History
        </button>
        <div
          className="learn-nav"
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setLearnOpen(true)
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse' && !event.currentTarget.contains(document.activeElement)) setLearnOpen(false)
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setLearnOpen(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && learnOpen) {
              setLearnOpen(false)
              learnButton.current?.focus()
            }
          }}
        >
          <button
            ref={learnButton}
            type="button"
            className="nav-tab"
            aria-current={learnActive ? 'page' : undefined}
            aria-expanded={learnOpen}
            aria-controls="learn-nav-links"
            onClick={(event) => setLearnOpen(event.detail > 0 && window.matchMedia('(hover: hover)').matches ? true : !learnOpen)}
          >
            Learn <span aria-hidden="true">▾</span>
          </button>
          <div id="learn-nav-links" className="learn-nav__links" hidden={!learnOpen}>
            <Link to="/spot-the-difference" aria-current={pathname === '/spot-the-difference' ? 'page' : undefined} onClick={() => setLearnOpen(false)}>
              Spot the Difference
            </Link>
            <Link to="/check-your-photo" aria-current={pathname === '/check-your-photo' ? 'page' : undefined} onClick={() => setLearnOpen(false)}>
              Check Your Photo
            </Link>
            <Link to="/learn" aria-current={pathname === '/learn' ? 'page' : undefined} onClick={() => setLearnOpen(false)}>
              Sample Forensics
            </Link>
          </div>
        </div>
        <button
          type="button"
          className="nav-tab"
          aria-current={aboutActive ? 'page' : undefined}
          onClick={() => navigate('/about-us')}
        >
          About
        </button>
        {isAdmin ? (
          <button
            type="button"
            className="nav-tab"
            aria-current={dashboardActive ? 'page' : undefined}
            onClick={() => navigate('/dashboard')}
          >
            Admin
          </button>
        ) : null}
      </nav>

      <main>{children}</main>
    </div>
  )
}
