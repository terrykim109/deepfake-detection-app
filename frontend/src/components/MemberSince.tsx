import React, { useEffect, useState } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { auth } from '../firebase'
import { useAppState } from '../state/AppState'

/* "Member since Nov 2026" on Profile. Read from Firebase, which records when
   the account was created; created_at on our own profile record is the first
   verified login instead, which can be later. */
export const MemberSince: React.FC = () => {
  const { user } = useAppState()
  const [created, setCreated] = useState<Date | null>(null)

  useEffect(
    () =>
      // Firebase restores its user a moment after a page reload
      onAuthStateChanged(auth, (fbUser) => {
        const time = fbUser?.uid === user?.user_id ? Date.parse(fbUser?.metadata.creationTime ?? '') : NaN
        setCreated(Number.isNaN(time) ? null : new Date(time))
      }),
    [user?.user_id],
  )

  if (!created) return null
  return (
    <p className="profile-email">
      Member since {created.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
    </p>
  )
}
