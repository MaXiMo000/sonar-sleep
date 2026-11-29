import { useState } from 'react'

export type Message = { tone: 'info' | 'error'; text: string }

/** Friendly text for an error, or null when the prompt was simply cancelled. */
function describe(e: unknown): string | null {
  const err = e as { name?: string; code?: string; message?: string }
  if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') return null
  if (err?.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') return 'This device already has a passkey for your account.'
  return err?.message || 'Something went wrong'
}

/** Runs one async action at a time and keeps its outcome message. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Message | null>(null)
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      if (ok) setMsg({ tone: 'info', text: ok })
    } catch (e) {
      const text = describe(e)
      if (text) setMsg({ tone: 'error', text })
    } finally {
      setBusy(false)
    }
  }
  return { busy, msg, run }
}
