import React, { useEffect, useRef, useState } from 'react'
import { Modal } from './Modal'
import { Button, PencilIcon, TextField } from './ui'
import { useAppState } from '../state/AppState'
import { HISTORY_NAME_MAX_LENGTH } from '../state/historyNames'

interface RenameResultModalProps {
  id: string
  fileName: string
  onClose: () => void
  /** `stored` differs from `requested` when the name was taken and got a "(n)" suffix. */
  onRenamed: (requested: string, stored: string) => void
}

export const RenameResultModal: React.FC<RenameResultModalProps> = ({ id, fileName, onClose, onRenamed }) => {
  const { renameResult } = useAppState()
  const [name, setName] = useState(fileName)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // Modal focuses itself on open; move on to the name so it can be typed over.
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const close = () => {
    if (!busy) onClose()
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const requested = name.trim()
    if (requested === fileName) {
      onClose()
      return
    }
    setBusy(true)
    setError(null)
    try {
      onRenamed(requested, await renameResult(id, requested))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename this result.')
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Rename Result"
      subtitle="If this name is already in your History, (1), (2)… is added."
      icon={<PencilIcon />}
      onClose={close}
      actions={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="rename-result" loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <form id="rename-result" className="history-rename-form" onSubmit={submit} noValidate>
        <TextField
          ref={inputRef}
          label="Result name"
          variant="filled"
          value={name}
          maxLength={HISTORY_NAME_MAX_LENGTH}
          onChange={(e) => {
            setName(e.target.value)
            setError(null)
          }}
          error={error}
          disabled={busy}
        />
      </form>
    </Modal>
  )
}
