import { useState } from 'react'
import { useStore } from '../store'

/** Söylemek yerine yazmak için: toplantıda, gürültüde ya da mikrofon yokken. */
export const press = (init: KeyboardEventInit) =>
  window.dispatchEvent(new CustomEvent('cador:tus', { detail: init }))

export function CommandBar() {
  const phase = useStore((s) => s.phase)
  const [text, setText] = useState('')
  const off = phase === 'offline' || phase === 'boot'
  const hearing = phase === 'listening' || phase === 'waking'

  return (
    <form
      className="c-bar"
      onSubmit={(e) => {
        e.preventDefault()
        if (off || !text.trim()) return
        window.dispatchEvent(new CustomEvent('cador:yaz', { detail: text }))
        setText('')
      }}
    >
      <button
        type="button"
        className={`c-mic ${hearing ? 'on' : ''}`}
        disabled={off}
        aria-label={hearing ? 'Dinlemeyi durdur' : 'Konuş'}
        title={hearing ? 'Dinlemeyi durdur (Esc)' : 'Konuş (Boşluk)'}
        onClick={(e) => {
          press(hearing ? { key: 'Escape' } : { key: ' ', code: 'Space' })
          e.currentTarget.blur()
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 013 3v6a3 3 0 01-6 0V6a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3" /></svg>
      </button>
      <input
        value={text}
        disabled={off}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.currentTarget.blur()
        }}
        placeholder="Bir komut yazın…"
        aria-label="Komut"
        autoComplete="off"
        maxLength={4000}
      />
      <button type="submit" className="c-send" disabled={off || !text.trim()} aria-label="Gönder">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3L3 11l7 3 3 7zM10 14L21 3" /></svg>
      </button>
    </form>
  )
}
