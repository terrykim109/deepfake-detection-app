import React, { useState } from 'react'
import { signOut } from 'firebase/auth'
import { accountApi } from '../api/client'
import { auth } from '../firebase'
import { useAppState } from '../state/AppState'
import { Modal } from './Modal'
import { Alert, Button, Card, CheckCircleIcon, TextField, TrashIcon } from './ui'

/* Must match CONFIRM_PHRASE in backend/routers/account.py */
const CONFIRM_PHRASE = 'DELETE'

const SESSION_ERROR =
  'We couldn’t confirm your login, so nothing was deleted. Please try again. If it keeps happening, log out and log back in.'

/** Remove what this browser keeps about a deleted account. Display settings stay. */
async function forgetAccount(userId: string) {
  try {
    localStorage.removeItem(`dfd.history.${userId}`)
    sessionStorage.clear()
  } catch {
    /* storage blocked: nothing was saved there either */
  }
  await signOut(auth).catch(() => undefined)
}

/* Account deletion on Profile, laid out like the Password card above it. */
export const DeleteAccountCard: React.FC = () => {
  const { isAdmin } = useAppState()
  const [open, setOpen] = useState(false)

  return (
    <>
      <Card className="profile-card profile-password" padding="md">
        <div className="profile-card__head">
          <h2>Delete account</h2>
          <p>
            {isAdmin
              ? 'Ask another admin to remove your admin access before deleting your account.'
              : 'Permanently delete your account and everything saved with it.'}
          </p>
        </div>
        <Button variant="danger" size="lg" onClick={() => setOpen(true)} disabled={isAdmin}>
          Delete account
        </Button>
      </Card>
      {open && <DeleteAccountModal onClose={() => setOpen(false)} />}
    </>
  )
}

const DeleteAccountModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { user } = useAppState()
  const [phrase, setPhrase] = useState('')
  const [error, setError] = useState('')
  const [stage, setStage] = useState<'confirm' | 'deleting' | 'done'>('confirm')
  const busy = stage === 'deleting'

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || busy || phrase !== CONFIRM_PHRASE) return
    setStage('deleting')
    setError('')
    // The session's token lasts an hour and is never renewed, so let Firebase renew it if it's about
    // to run out. Don't force a new one: the server refuses a token issued "in the future", which a
    // brand-new token is whenever the server's clock runs slightly behind Google's.
    const fbUser = auth.currentUser?.uid === user.user_id ? auth.currentUser : null
    const idToken = await fbUser?.getIdToken().catch(() => undefined)
    const { error: failure } = await accountApi.delete(phrase, idToken)
    if (failure) {
      // auth_dependency.py's login errors all mention a token, which means nothing to users
      setError(/token/i.test(failure) ? SESSION_ERROR : failure)
      setStage('confirm')
      return
    }
    await forgetAccount(user.user_id)
    setStage('done')
  }

  if (stage === 'done') {
    /* A full page load instead of the app's signOut(), which would log a
       "logged out" event under the id we just deleted. */
    const leave = () => window.location.assign('/')
    return (
      <Modal
        title="Account deleted"
        subtitle="Your account and everything saved with it have been deleted."
        icon={<CheckCircleIcon />}
        tone="success"
        onClose={leave}
        actions={<Button onClick={leave}>OK</Button>}
      />
    )
  }

  return (
    <Modal
      title="Delete your account?"
      subtitle="Your profile, username and all your analysis results will be permanently deleted. This can’t be undone."
      icon={<TrashIcon />}
      tone="danger"
      onClose={busy ? () => {} : onClose}
      actions={
        <>
          <Button variant="ghost" size="lg" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="delete-account"
            variant="danger"
            size="lg"
            disabled={phrase !== CONFIRM_PHRASE}
            loading={busy}
          >
            {busy ? 'Deleting…' : 'Delete account'}
          </Button>
        </>
      }
    >
      <form id="delete-account" className="password-form" onSubmit={submit} noValidate>
        <TextField
          variant="filled"
          label={`Type ${CONFIRM_PHRASE} to confirm`}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
          disabled={busy}
        />
        {error && <Alert tone="error">{error}</Alert>}
      </form>
    </Modal>
  )
}
