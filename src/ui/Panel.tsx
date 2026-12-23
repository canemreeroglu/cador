import { useState, type ReactNode } from 'react'

/** Köşeli, katlanabilir HUD paneli. Katlanma durumu bu bilgisayarda hatırlanır. */
export function Panel({ id, title, summary, className = '', children }: {
  id: string
  title: string
  summary?: ReactNode
  className?: string
  children: ReactNode
}) {
  const key = `cador.katli.${id}`
  const [folded, setFolded] = useState(() => localStorage.getItem(key) === '1')
  const toggle = () => {
    localStorage.setItem(key, folded ? '0' : '1')
    setFolded(!folded)
  }
  return (
    <section className={`c-panel ${folded ? 'c-folded' : ''} ${className}`} aria-label={title}>
      <button
        type="button"
        className="c-fold"
        aria-expanded={!folded}
        onClick={(e) => {
          toggle()
          // Odak düğmede kalırsa Boşluk hem paneli katlar hem dinlemeye geçer.
          e.currentTarget.blur()
        }}
      >
        <h2>{title}</h2>
        <span className="c-sum">{summary}</span>
        <svg className="c-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {!folded && <div className="c-body">{children}</div>}
    </section>
  )
}
