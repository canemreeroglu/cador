import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import * as voiceid from '../lib/voiceid'

/**
 * Ses kaydı ekranı.
 *
 * Kullanıcı üç kez adını söyler, altı cümle okur. Her satır, konuşma bitince
 * kendiliğinden kaydedilir. Ekran açıkken ses döngüsü sağırdır: okunan
 * cümleler komut sanılmaz.
 */

const LINES: { kind: 'ad' | 'cumle'; text: string }[] = [
  { kind: 'ad', text: 'Hey Cador' },
  { kind: 'ad', text: 'Hey Cador' },
  { kind: 'ad', text: 'Hey Cador' },
  { kind: 'cumle', text: 'Bugün hava nasıl, akşam yağmur yağacak mı?' },
  { kind: 'cumle', text: 'Piyasalarda son durum nedir, dolar ve altın kaç lira oldu?' },
  { kind: 'cumle', text: 'Soğutma sisteminin durumunu kontrol et ve bana kısaca raporla.' },
  { kind: 'cumle', text: 'Gelen kutumdaki okunmamış mailleri önem sırasına göre özetle.' },
  { kind: 'cumle', text: 'Saat üç buçukta toplantım var, bana yarım saat önce hatırlat.' },
  { kind: 'cumle', text: 'Bu ayın hakediş dosyasını aç, eksik kalan kalemleri listele.' },
]

const QUIET_MS = 900
const MAX_MS = 14000
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Bir satır boyunca dinler; konuşma başlayıp bitince o sesi döndürür. */
async function capture(kind: 'ad' | 'cumle', gone: () => boolean): Promise<Float32Array<ArrayBuffer> | null> {
  const t0 = performance.now()
  const minSpeech = kind === 'ad' ? 350 : 1500
  let floor = 0.004
  let spoken = 0
  let first = 0
  let last = 0
  let prev = t0
  while (!gone()) {
    await wait(40)
    const now = performance.now()
    const level = voiceid.loudness()
    if (level > Math.max(0.008, floor * 3)) {
      spoken += now - prev
      first ||= now
      last = now
    } else {
      floor += (level - floor) * 0.05
    }
    prev = now
    if ((spoken >= minSpeech && now - last > QUIET_MS) || now - t0 > MAX_MS) {
      return voiceid.slice((first || t0) - 250, now)
    }
  }
  return null
}

type Stage = 'intro' | 'record' | 'saving' | 'done'

export function VoiceLock() {
  const open = useStore((s) => s.enrolling)
  return open ? <Panel /> : null
}

function Panel() {
  const lock = useStore((s) => s.voiceLock)
  const close = () => useStore.getState().setEnrolling(false)
  const [stage, setStage] = useState<Stage>('intro')
  const [step, setStep] = useState(0)
  const [note, setNote] = useState('')
  const run = useRef(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      // Yarım kalan kaydı köprü de unutsun.
      run.current++
      void voiceid.enroll.cancel().catch(() => {})
    }
  }, [])

  const begin = async () => {
    const mine = ++run.current
    const gone = () => mine !== run.current
    setNote('')
    setStep(0)
    setStage('record')
    try {
      await voiceid.startTap()
      await voiceid.enroll.start()
      for (let i = 0; i < LINES.length; ) {
        if (gone()) return
        setStep(i)
        await wait(350)
        const pcm = await capture(LINES[i].kind, gone)
        if (!pcm || gone()) return
        const r = await voiceid.enroll.sample(i, LINES[i].kind, pcm)
        if (gone()) return
        setNote(r.ok ? '' : (r.error ?? 'Tekrar okuyun.'))
        if (r.ok) i++
      }
      setStage('saving')
      const done = await voiceid.enroll.finish()
      if (gone()) return
      if (!done.ok) {
        setNote(`${done.error ?? 'Kayıt tamamlanamadı.'} Sessiz bir yerde yeniden deneyin.`)
        setStage('intro')
        return
      }
      await voiceid.refresh()
      setStage('done')
    } catch (err) {
      if (gone()) return
      setNote(`Kayıt yapılamadı: ${(err as Error).message}`)
      setStage('intro')
    }
  }

  const toggle = () =>
    void voiceid.setLocked(!lock.locked).catch((err: Error) => setNote(err.message))

  return (
    <div className="vl-back">
      <div className="vl-card" role="dialog" aria-label="Ses kilidi">
        <div className="cador-title">
          <span className="cador-title-mark" />
          SES KİLİDİ
        </div>

        {stage === 'intro' && (
          <>
            <h2>{lock.enrolled ? 'Sesiniz kayıtlı' : 'Cador sesinizi tanısın'}</h2>
            <p>
              {lock.enrolled
                ? `Kilit şu an ${lock.locked ? 'açık: Cador yalnızca sizin sesinize yanıt verir.' : 'kapalı: Cador herkese yanıt verir.'}`
                : 'Üç kez “Hey Cador” deyip altı cümle okuyun. Yaklaşık bir dakika sürer; sonra Cador yalnızca sizin sesinize yanıt verir.'}
            </p>
            <p className="vl-dim">
              Kayıt sırasında çevrede başkası konuşmasın. Her gün konuştuğunuz mesafeden, doğal
              sesinizle okuyun. Ses kaydı saklanmaz; yalnızca sayısal ses izi bu bilgisayarda kalır.
            </p>
            {note && <p className="vl-note">{note}</p>}
            <div className="vl-row">
              <button className="vl-main" onClick={() => void begin()}>
                {lock.enrolled ? 'Yeniden kaydet' : 'Kaydı başlat'}
              </button>
              {lock.enrolled && (
                <button onClick={toggle}>{lock.locked ? 'Kilidi kapat' : 'Kilidi aç'}</button>
              )}
              <button onClick={close}>{lock.enrolled ? 'Kapat' : 'Sonra'}</button>
            </div>
          </>
        )}

        {stage === 'record' && (
          <>
            <p className="vl-dim">
              {step + 1} / {LINES.length} · yüksek sesle okuyun
            </p>
            <h2 className="vl-line">“{LINES[step].text}”</h2>
            <Meter />
            <p className="vl-note">{note || '\u00a0'}</p>
            <div className="vl-row">
              <button onClick={close}>Vazgeç</button>
            </div>
          </>
        )}

        {stage === 'saving' && <h2>Ses iziniz hazırlanıyor…</h2>}

        {stage === 'done' && (
          <>
            <h2>Tamam. Artık yalnızca sizin sesinize yanıt veriyorum.</h2>
            <p className="vl-dim">
              Sesiniz tanınmazsa <kbd>K</kbd> ile bu ekranı açıp yeniden kaydedin.
            </p>
            <div className="vl-row">
              <button className="vl-main" onClick={close}>
                Bitir
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Meter() {
  const [v, setV] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setV(Math.min(1, voiceid.loudness() * 8)), 60)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="vl-meter">
      <span style={{ transform: `scaleX(${Math.max(0.02, v)})` }} />
    </div>
  )
}
