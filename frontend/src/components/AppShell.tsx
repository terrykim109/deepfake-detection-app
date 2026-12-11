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
const LEARN_PATHS = ['/learn']
const ABOUT_PATHS = ['/about-us']

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { isAdmin } = useAppState()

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
        <button
          type="button"
          className="nav-tab"
          aria-current={learnActive ? 'page' : undefined}
          onClick={() => navigate('/learn')}
        >
          Learn
        </button>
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
