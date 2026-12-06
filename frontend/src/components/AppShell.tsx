import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAppState } from '../state/AppState'
import { IconButton } from './ui'
import { SettingsMenu } from './SettingsMenu'

/* The logo has no background, so the dark theme swaps in the version
   with a white wordmark (layout.css) */
export const Logo: React.FC<{ to?: string }> = ({ to = '/' }) => (
  <Link className="app-logo" to={to} aria-label="Deepfake Detection home">
    <img className="app-logo__light" src="/assets/logo-teal.png" alt="Deepfake Detection" />
    <img className="app-logo__dark" src="/assets/logo-teal-dark.png" alt="Deepfake Detection" />
  </Link>
)

const ANALYZE_PATHS = ['/upload', '/results']
const HISTORY_PATHS = ['/history', '/result/']
const LEARN_PATHS = ['/learn']

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { isAdmin } = useAppState()

  const analyzeActive = ANALYZE_PATHS.some((p) => pathname.startsWith(p))
  const historyActive = HISTORY_PATHS.some((p) => pathname.startsWith(p))
  const learnActive = LEARN_PATHS.some((p) => pathname.startsWith(p))
  const dashboardActive = pathname.startsWith('/dashboard')

  return (
    <div className="ui-container">
      <header className="app-header">
        <Logo to="/upload" />
        <div className="app-header__actions">
          <SettingsMenu />
          <IconButton
            className="app-account"
            icon="/assets/account-circle.svg"
            label="Account"
            onClick={() => navigate('/profile')}
            aria-current={pathname.startsWith('/profile') ? 'page' : undefined}
          />
        </div>
      </header>

      <nav className="nav-bar" aria-label="Main">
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
        {isAdmin ? (
          <button
            type="button"
            className="nav-tab"
            aria-current={dashboardActive ? 'page' : undefined}
            onClick={() => navigate('/dashboard')}
          >
            Dashboard
          </button>
        ) : null}
      </nav>

      <main>{children}</main>
    </div>
  )
}
