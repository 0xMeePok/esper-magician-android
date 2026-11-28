import { useState } from 'react'
import { copyText, exportText, revealFile } from '../native/files.ts'
import { IN_APP } from '../native/tauri.ts'
import { callAndroid, ON_ANDROID } from '../native/android.ts'
import { addAppLog } from '../native/appLog.ts'

/** Copy and Export buttons for a log, with what happened. */
export default function LogTools({ what, text, onClear }: { what: 'screen-log' | 'app-log'; text: () => string; onClear?: () => void }) {
  const [message, setMessage] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const name = what === 'screen-log' ? 'screen log' : 'app log'

  async function copy() {
    try {
      setMessage(await copyText(text(), name))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    }
    setSaved(null)
  }

  async function save() {
    try {
      const result = await exportText(what, text())
      setMessage(result.message)
      setSaved(result.path)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
      setSaved(null)
    }
  }

  return (
    <div className="log-tools">
      <button type="button" className="button button-small" onClick={() => void copy()}>
        Copy
      </button>
      <button type="button" className="button button-small" onClick={() => void save()}>
        Export
      </button>
      {ON_ANDROID ? (
        <button
          type="button"
          className="button button-small"
          onClick={() => {
            const shared = callAndroid((bridge) => bridge.shareText(`ESPER Magician ${name}`, text()))
            addAppLog('app', shared?.ok ? `shared the ${name}` : `couldn't share the ${name}: ${shared?.detail}`, shared?.ok ? 'info' : 'error')
          }}
        >
          Share
        </button>
      ) : null}
      {onClear ? (
        <button type="button" className="button button-small" onClick={onClear}>
          Clear
        </button>
      ) : null}
      {message ? (
        <span className="helper log-tools__message" role="status">
          {message}
          {saved && IN_APP && !ON_ANDROID ? (
            <>
              {' '}
              <button type="button" className="link-button" onClick={() => void revealFile(saved)}>
                Show in Finder
              </button>
            </>
          ) : null}
        </span>
      ) : null}
    </div>
  )
}
