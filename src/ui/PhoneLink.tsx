import { useEffect, useState } from 'react'
import qrcode from 'qrcode-generator'
import { BRIDGE_HTTP_URL } from '../config'
import { useStore } from '../store'

/**
 * Telefon eşleştirme ekranı (P tuşu).
 *
 * QR kodu beş dakika geçerlidir ve bir kez kullanılır. Eşleşen telefon Cador'a
 * yazabilir ve bilgisayardaki dosyalara ulaşabilir; bu yüzden kod yalnızca bu
 * ekranda görünür.
 */

type Info = { paired: boolean; listening: boolean; pairing: boolean; lastSeen: number | null }
type Pair = { url: string; address: string; seconds: number }

const call = async <T,>(path: string, method = 'GET'): Promise<T> => {
  const res = await fetch(`${BRIDGE_HTTP_URL}/cador/phone${path}`, { method })
  const data = (await res.json()) as T & { error?: string }
  if (!res.ok) throw new Error(data.error ?? 'Bağlantı kurulamadı.')
  return data
}

function Qr({ text }: { text: string }) {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  const n = q.getModuleCount()
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`
  return (
    <svg className="ph-qr" viewBox={`0 0 ${n + 8} ${n + 8}`} role="img" aria-label="Telefon eşleştirme kodu">
      <rect width="100%" height="100%" fill="#fff" />
      <path d={d} fill="#000" shapeRendering="crispEdges" />
    </svg>
  )
}

export function PhoneLink() {
  const open = useStore((s) => s.phoneOpen)
  return open ? <Panel /> : null
}

function Panel() {
  const [info, setInfo] = useState<Info | null>(null)
  const [pair, setPair] = useState<Pair | null>(null)
  const [note, setNote] = useState('')
  const close = () => useStore.getState().setPhoneOpen(false)

  useEffect(() => {
    let alive = true
    const load = () =>
      call<Info>('')
        .then((i) => {
          if (!alive) return
          setInfo(i)
          // Kod kullanıldı ya da süresi doldu.
          if (!i.pairing) setPair(null)
        })
        .catch((e: Error) => alive && setNote(e.message))
    void load()
    const id = setInterval(load, 1500)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => {
      alive = false
      clearInterval(id)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const begin = () => {
    setNote('')
    call<Pair>('/pair', 'POST').then(setPair).catch((e: Error) => setNote(e.message))
  }
  const forget = () => {
    call<Info>('/unpair', 'POST').then(setInfo).catch((e: Error) => setNote(e.message))
  }

  return (
    <div className="vl-back">
      <div className="vl-card" role="dialog" aria-label="Telefon bağlantısı">
        <div className="cador-title">
          <span className="cador-title-mark" />
          TELEFON
        </div>
        {pair ? (
          <>
            <h2>iPhone kamerasıyla okutun</h2>
            <Qr text={pair.url} />
            <p className="vl-dim">
              Telefon aynı Wi-Fi ağında olmalı. Safari “Bağlantı gizli değil” derse Ayrıntılar’a, sonra
              “bu web sitesini ziyaret et”e dokunun: sertifikayı bu bilgisayar kendisi ürettiği için sorar.
              Kod 5 dakika geçerlidir ve bir kez kullanılır.
            </p>
          </>
        ) : (
          <>
            <h2>{info?.paired ? 'Telefonunuz bağlı' : 'iPhone’unuzu bağlayın'}</h2>
            <p>
              {info?.paired
                ? `Son bağlantı: ${info.lastSeen ? new Date(info.lastSeen).toLocaleString('tr-TR') : 'bu açılışta henüz yok'}.`
                : 'Telefondan Cador’a yazabilir, bilgisayardaki dosyaları açabilir ve fotoğraf ya da belge gönderebilirsiniz.'}
            </p>
            <p className="vl-dim">
              Eşleşen telefon bu bilgisayara tam yetkiyle ulaşır. Telefonunuzu kaybederseniz bağlantıyı
              buradan kaldırın.
            </p>
          </>
        )}
        {note && <p className="vl-note">{note}</p>}
        <div className="vl-row">
          {!pair && (
            <button className="vl-main" onClick={begin}>
              {info?.paired ? 'Başka telefon bağla' : 'QR kodu göster'}
            </button>
          )}
          {info?.paired && <button onClick={forget}>Bağlantıyı kaldır</button>}
          <button onClick={close}>Kapat</button>
        </div>
      </div>
    </div>
  )
}
