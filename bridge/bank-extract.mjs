import { readFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

/**
 * Bir belgeden düz metin çıkaran alt süreç. Bozuk ya da kötü niyetli bir belge
 * yalnızca bu süreci düşürebilir; bank-worker.mjs onu yeniden başlatır.
 *
 * Mesaj: { id, path } -> { id, parts: [{ loc, text }] } ya da { id, error }
 */

const require = createRequire(import.meta.url)
const MAX_CHARS = 400_000

let pdfjs = null
async function pdf(path) {
  pdfjs ??= await import('pdfjs-dist/legacy/build/pdf.mjs')
  const root = dirname(require.resolve('pdfjs-dist/package.json'))
  const task = pdfjs.getDocument({
    data: new Uint8Array(readFileSync(path)),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
    cMapUrl: pathToFileURL(join(root, 'cmaps')).href + '/',
    cMapPacked: true,
    standardFontDataUrl: pathToFileURL(join(root, 'standard_fonts')).href + '/',
  })
  const doc = await task.promise
  const parts = []
  let total = 0
  for (let i = 1; i <= Math.min(doc.numPages, 400) && total < MAX_CHARS; i++) {
    const page = await doc.getPage(i)
    const { items } = await page.getTextContent()
    const text = items.map((t) => t.str + (t.hasEOL ? '\n' : ' ')).join('')
    page.cleanup()
    total += text.length
    if (text.trim()) parts.push({ loc: `sayfa ${i}`, text })
  }
  await task.destroy()
  return parts
}

function sheets(path) {
  const X = require('xlsx')
  const book = X.read(readFileSync(path), { sheetRows: 3000, cellFormula: false, cellHTML: false, cellStyles: false, bookVBA: false })
  return book.SheetNames.slice(0, 60).map((name) => {
    const rows = X.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: false, blankrows: false, defval: '' })
    const text = rows
      .map((r) => r.map((c) => String(c).replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | '))
      .filter(Boolean)
      .join('\n')
    return { loc: `sayfa "${name}"`, text }
  })
}

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&')

/** .docx: gövde, dipnot ve başlıklar. Tablo hücreleri " | " ile ayrılır. */
function docx(path) {
  const { unzipSync, strFromU8 } = require('fflate')
  const files = unzipSync(readFileSync(path), { filter: (f) => /^word\/(document|footnotes|header\d*)\.xml$/.test(f.name) && f.originalSize < 60e6 })
  const text = Object.keys(files)
    .sort()
    .map((k) =>
      [...strFromU8(files[k]).matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<\/w:tc>|<\/w:(?:p|tr)>|<w:br[ /]/g)]
        .map((m) => (m[1] !== undefined ? m[1] : m[0] === '</w:tc>' ? ' | ' : m[0] === '<w:tab/>' ? ' ' : '\n'))
        .join('')
        .replace(/\n \| /g, ' | '),
    )
    .join('\n')
  return [{ loc: '', text: unxml(text) }]
}

async function word(path) {
  const Extractor = require('word-extractor')
  const d = await new Extractor().extract(path)
  return [{ loc: '', text: [d.getBody(), d.getFootnotes(), d.getHeaders?.({ includeFooters: false }) ?? ''].join('\n') }]
}

function slides(path) {
  const { unzipSync, strFromU8 } = require('fflate')
  const files = unzipSync(readFileSync(path), { filter: (f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) && f.originalSize < 20e6 })
  const n = (s) => Number(/\d+/.exec(s.split('/').pop())[0])
  return Object.keys(files)
    .sort((a, b) => n(a) - n(b))
    .map((k) => ({ loc: `slayt ${n(k)}`, text: [...strFromU8(files[k]).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => unxml(m[1])).join(' ') }))
}

function plain(path) {
  const b = readFileSync(path)
  let text = new TextDecoder('utf-8').decode(b)
  // UTF-8 değilse Türkçe Windows kodlaması.
  if (text.includes('\ufffd')) text = new TextDecoder('windows-1254').decode(b)
  return [{ loc: '', text }]
}

export async function extract(path) {
  const ext = extname(path).toLowerCase()
  const parts =
    ext === '.pdf' ? await pdf(path)
    : /^\.xls[xm]?$/.test(ext) ? sheets(path)
    : ext === '.docx' ? docx(path)
    : ext === '.doc' ? await word(path)
    : ext === '.pptx' ? slides(path)
    : plain(path)
  let left = MAX_CHARS
  return parts
    .map((p) => ({ loc: p.loc, text: p.text.replaceAll('\0', '').replace(/[\u2580-\u259f]+/g, ' ').replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim() }))
    .filter((p) => p.text && (left -= p.text.length) > -MAX_CHARS)
}

if (process.send) {
  process.on('message', async ({ id, path }) => {
    try {
      process.send({ id, parts: await extract(path) })
    } catch (err) {
      process.send({ id, error: String(err?.message ?? err).slice(0, 200) })
    }
  })
  process.on('disconnect', () => process.exit())
}
