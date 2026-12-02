import React, { useEffect, useId, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAppState } from '../state/AppState'
import { IconButton } from './ui'

/* Header account button + dropdown menu matching SettingsMenu.
   Escape returns focus to the trigger; clicking outside or tabbing out closes it. */

export const AccountMenu: React.FC = () => {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { signOut, loading } = useAppState()

  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const firstItemRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const triggerId = useId()

  useEffect(() => {
    if (!open) return
    firstItemRef.current?.focus()

    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      document.getElementById(triggerId)?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, triggerId])

  const onBlur = (e: React.FocusEvent) => {
    if (e.relatedTarget && !rootRef.current?.contains(e.relatedTarget as Node)) {
      setOpen(false)
    }
  }

  const goToProfile = () => {
    setOpen(false)
    navigate('/profile')
  }

  const handleLogout = async () => {
    setOpen(false)
    await signOut()
    navigate('/login')
  }

  return (
    <div className="ui-account-menu" ref={rootRef} onBlur={onBlur}>
      <IconButton
        id={triggerId}
        className="app-account"
        icon="/assets/account-circle.svg"
        label="Account"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-current={pathname.startsWith('/profile') ? 'page' : undefined}
        onClick={() => setOpen((o) => !o)}
      />

      {open && (
        <div id={menuId} className="ui-account-menu__panel" role="menu" aria-label="Account">
          <button
            ref={firstItemRef}
            type="button"
            role="menuitem"
            className="ui-account-menu__item"
            onClick={goToProfile}
          >
            My profile
          </button>
          <button
            type="button"
            role="menuitem"
            className="ui-account-menu__item ui-account-menu__item--danger"
            disabled={loading}
            onClick={() => void handleLogout()}
          >
            Logout
          </button>
        </div>
      )}
    </div>
  )
}
