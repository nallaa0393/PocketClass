// Minimal, dependency-free PDF text extraction for the Workers runtime.
//
// Scope: text-based PDFs whose page content streams are either uncompressed or
// FlateDecode. That covers documents exported by word processors, slide tools and
// report generators. Scanned (image-only) PDFs have no text operators — the caller
// gets `{ ok: false, reason: 'no_text_layer' }` so the UI can offer OCR/transcript.
//
// No Node APIs: inflation uses the platform DecompressionStream, available in
// Workers, and the parser is a byte scanner over Uint8Array.

export interface PdfExtractResult {
  ok: boolean
  pages: string[]
  text: string
  pageCount: number
  /** True when a text layer existed but yielded almost nothing. */
  lowYield: boolean
  reason?: 'not_a_pdf' | 'encrypted' | 'no_text_layer' | 'parse_failed'
}

const decoder = new TextDecoder('latin1')

/** Latin-1 / WinAnsi bytes → string (PDF default encodings). */
export function decodePdfString(bytes: Uint8Array): string {
  // Handle UTF-16BE BOM (used by some PDFs for non-Latin text).
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = ''
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1]
      out += String.fromCharCode(code)
    }
    return out
  }
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (b === 0x0d) out += '\n'
    else if (b === 0x0a) out += '\n'
    else if (b >= 0x20 || b === 0x09) out += String.fromCharCode(b)
    else out += ' '
  }
  return out
}

async function inflate(data: Uint8Array, raw: boolean): Promise<Uint8Array | null> {
  try {
    const ds = new DecompressionStream(raw ? 'deflate-raw' : 'deflate')
    const stream = new Blob([data]).stream().pipeThrough(ds)
    const buf = await new Response(stream).arrayBuffer()
    return new Uint8Array(buf)
  } catch {
    return null
  }
}

interface PdfStringToken {
  type: 'string'
  value: string
}

/** ASCII85 (PDF flavour: may end with `~>`), used by many PDF writers before Flate. */
export function ascii85Decode(src: Uint8Array): Uint8Array {
  const out: number[] = []
  const group: number[] = []
  let i = 0
  // skip leading whitespace
  while (i < src.length && isPdfWs(src[i])) i++
  // optional <~ prefix
  if (src[i] === 0x3c && src[i + 1] === 0x7e) i += 2
  while (i < src.length) {
    const c = src[i]
    i++
    if (isPdfWs(c)) continue
    if (c === 0x7e /* ~ */) break // ~> terminator
    if (c === 0x7a /* z */ && group.length === 0) {
      out.push(0, 0, 0, 0)
      continue
    }
    if (c < 0x21 || c > 0x75) continue
    group.push(c - 0x21)
    if (group.length === 5) {
      let v = 0
      for (const d of group) v = v * 85 + d
      out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff)
      group.length = 0
    }
  }
  if (group.length) {
    const n = group.length
    while (group.length < 5) group.push(84)
    let v = 0
    for (const d of group) v = v * 85 + d
    const bytes = [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]
    out.push(...bytes.slice(0, n - 1))
  }
  return new Uint8Array(out)
}

function isPdfWs(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x00
}

/** Reads the filter chain declared in a stream dictionary, in decode order. */
function filterChain(dict: string): string[] {
  const out: string[] = []
  const bracket = /\/Filter\s*\[([^\]]*)\]/.exec(dict)
  if (bracket) {
    for (const m of bracket[1].matchAll(/\/([A-Za-z0-9]+)/g)) out.push(m[1])
    return out
  }
  const single = /\/Filter\s*\/([A-Za-z0-9]+)/.exec(dict)
  if (single) out.push(single[1])
  return out
}

/** Applies a PDF stream filter chain. Returns null when an unsupported filter is present. */
async function applyFilters(data: Uint8Array, filters: string[]): Promise<Uint8Array | null> {
  let cur: Uint8Array | null = data
  for (const f of filters) {
    if (!cur) return null
    if (f === 'ASCII85Decode' || f === 'A85') {
      cur = ascii85Decode(cur)
    } else if (f === 'FlateDecode' || f === 'Fl') {
      const z = await inflate(cur, false)
      cur = z ?? (await inflate(cur, true))
    } else if (f === 'ASCIIHexDecode' || f === 'AHx') {
      const hex = decoder.decode(cur).replace(/[^0-9a-fA-F]/g, '')
      const safe = hex.length % 2 ? hex + '0' : hex
      const bytes = new Uint8Array(safe.length / 2)
      for (let j = 0; j < bytes.length; j++) bytes[j] = parseInt(safe.slice(j * 2, j * 2 + 2), 16)
      cur = bytes
    } else {
      return null // image codecs (DCTDecode, JPXDecode…) carry no text
    }
  }
  return cur
}

/** Reads a PDF literal string starting at `(` and returns the decoded value. */
function readLiteralString(src: Uint8Array, start: number): { value: string; end: number } {
  const out: number[] = []
  let depth = 1
  let i = start + 1
  while (i < src.length) {
    const c = src[i]
    if (c === 0x5c /* \ */) {
      const n = src[i + 1]
      i += 2
      switch (n) {
        case 0x6e: out.push(0x0a); break // n
        case 0x72: out.push(0x0d); break // r
        case 0x74: out.push(0x09); break // t
        case 0x62: out.push(0x08); break // b
        case 0x66: out.push(0x0c); break // f
        case 0x28: out.push(0x28); break // (
        case 0x29: out.push(0x29); break // )
        case 0x5c: out.push(0x5c); break // \
        case 0x0d:
          if (src[i] === 0x0a) i++
          break
        case 0x0a: break
        default:
          if (n >= 0x30 && n <= 0x37) {
            // octal escape, up to 3 digits
            let val = n - 0x30
            let digits = 1
            while (digits < 3 && src[i] >= 0x30 && src[i] <= 0x37) {
              val = val * 8 + (src[i] - 0x30)
              i++
              digits++
            }
            out.push(val & 0xff)
          } else if (n !== undefined) {
            out.push(n)
          }
      }
      continue
    }
    if (c === 0x28 /* ( */) { depth++; out.push(c); i++; continue }
    if (c === 0x29 /* ) */) { depth--; i++; if (depth === 0) break; out.push(c); continue }
    out.push(c)
    i++
  }
  return { value: decodePdfString(new Uint8Array(out)), end: i }
}

function readHexString(src: Uint8Array, start: number): { value: string; end: number } {
  let hex = ''
  let i = start + 1
  while (i < src.length && src[i] !== 0x3e /* > */) {
    const c = src[i]
    if ((c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66)) hex += String.fromCharCode(c)
    i++
  }
  if (hex.length % 2) hex += '0'
  const bytes = new Uint8Array(Math.floor(hex.length / 2))
  for (let j = 0; j < bytes.length; j++) bytes[j] = parseInt(hex.slice(j * 2, j * 2 + 2), 16)
  return { value: decodePdfString(bytes), end: i + 1 }
}

/**
 * Extracts text from a PDF content stream (after inflation).
 * Recognises the text-showing operators Tj, TJ, ' and " and inserts line breaks
 * for the cursor-move operators (Td, TD, T-star, ET) so paragraphs survive.
 */
function extractFromContentStream(src: Uint8Array): string {
  const pieces: string[] = []
  let i = 0
  let pendingNewline = false
  let lastWasText = false
  const pushText = (t: string) => {
    if (!t) return
    if (pendingNewline && lastWasText) pieces.push('\n')
    pendingNewline = false
    pieces.push(t)
    lastWasText = true
  }
  while (i < src.length) {
    const c = src[i]
    // literal string
    if (c === 0x28) {
      const { value, end } = readLiteralString(src, i)
      i = end
      // peek operator after whitespace
      let j = i
      while (j < src.length && (src[j] === 0x20 || src[j] === 0x0a || src[j] === 0x0d || src[j] === 0x09)) j++
      const op = decoder.decode(src.subarray(j, Math.min(src.length, j + 2)))
      if (op.startsWith('Tj') || op.startsWith('Td') || op.startsWith('TD') || op.startsWith('T*')) pushText(value)
      else if (op.startsWith('TJ')) pushText(value)
      i = j
      continue
    }
    // hex string
    if (c === 0x3c && src[i + 1] !== 0x3c /* not a dict */) {
      const { value, end } = readHexString(src, i)
      i = end
      let j = i
      while (j < src.length && (src[j] === 0x20 || src[j] === 0x0a || src[j] === 0x0d || src[j] === 0x09)) j++
      const op = decoder.decode(src.subarray(j, Math.min(src.length, j + 2)))
      if (op.startsWith('Tj') || op.startsWith('TJ')) pushText(value)
      i = j
      continue
    }
    // operators that move the text cursor
    if (c === 0x54 /* T */ || c === 0x45 /* E */) {
      const two = decoder.decode(src.subarray(i, Math.min(src.length, i + 3)))
      if (two === 'T*' || two === 'Td ' || two === 'TD ' || two === 'Td' || two === 'TD' || two === 'Tm ') {
        pendingNewline = true
        i += 2
        continue
      }
      if (two === 'ET' || two.startsWith('ET')) {
        pendingNewline = true
        i += 2
        continue
      }
    }
    // closing TJ array with kerning — treat as a small space
    if (c === 0x5d /* ] */) {
      pendingNewline = false
      pieces.push(' ')
      i++
      continue
    }
    i++
  }
  return pieces.join('')
}

function findStreams(buf: Uint8Array): { dict: string; data: Uint8Array }[] {
  const out: { dict: string; data: Uint8Array }[] = []
  const hay = decoder.decode(buf)
  let from = 0
  while (true) {
    const sIdx = hay.indexOf('stream', from)
    if (sIdx < 0) break
    // "endstream"/"stream" guard: must be preceded by newline or 'r' of "endstream"
    const before = hay.slice(Math.max(0, sIdx - 12), sIdx)
    if (before.endsWith('end') || before.endsWith('nds')) {
      from = sIdx + 6
      continue
    }
    let dataStart = sIdx + 6
    if (hay[dataStart] === '\r') dataStart++
    if (hay[dataStart] === '\n') dataStart++
    const eIdx = hay.indexOf('endstream', dataStart)
    if (eIdx < 0) break
    let dataEnd = eIdx
    // trim the EOL right before endstream
    if (hay[dataEnd - 1] === '\n') dataEnd--
    if (hay[dataEnd - 1] === '\r') dataEnd--
    const dictStart = hay.lastIndexOf('<<', sIdx)
    const dict = dictStart >= 0 ? hay.slice(dictStart, sIdx) : ''
    out.push({ dict, data: buf.subarray(dataStart, dataEnd) })
    from = eIdx + 9
  }
  return out
}

/** Extracts the readable text of a PDF. Never throws. */
export async function extractPdfText(input: ArrayBuffer | Uint8Array): Promise<PdfExtractResult> {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input)
  const result: PdfExtractResult = { ok: false, pages: [], text: '', pageCount: 0, lowYield: false }
  // magic bytes: %PDF-
  if (buf.length < 8 || buf[0] !== 0x25 || buf[1] !== 0x50 || buf[2] !== 0x44 || buf[3] !== 0x46) {
    return { ...result, reason: 'not_a_pdf' }
  }
  const head = decoder.decode(buf.subarray(0, Math.min(buf.length, 4096)))
  if (/\/Encrypt\b/.test(head)) return { ...result, reason: 'encrypted' }

  try {
    const streams = findStreams(buf)
    const chunks: string[] = []
    for (const { dict, data } of streams) {
      const isImage = /\/Subtype\s*\/Image/.test(dict)
      const isFont = /\/Type\s*\/Font\b/.test(dict) || /\/Length1\b/.test(dict)
      if (isImage || isFont) continue
      const filters = filterChain(dict)
      const content = filters.length ? await applyFilters(data, filters) : data
      if (!content) continue
      // Only parse streams that look like content streams (have text operators).
      const probe = decoder.decode(content.subarray(0, Math.min(content.length, 512)))
      if (!/\b(BT|Tj|TJ|Td|ET)\b/.test(probe)) continue
      const text = extractFromContentStream(content)
      if (text.trim()) chunks.push(text)
    }
    const pageGuess = countPages(buf, head)
    const text = normalisePdfText(chunks.join('\n'))
    result.pages = chunks
    result.text = text
    result.pageCount = pageGuess
    result.ok = true
    result.lowYield = text.replace(/\s/g, '').length < 40
    if (!text.trim()) result.reason = 'no_text_layer'
    return result
  } catch {
    return { ...result, reason: 'parse_failed' }
  }
}

/** Rough page count: max /Count found in the catalog, else number of "/Type /Page" objects. */
function countPages(buf: Uint8Array, head: string): number {
  const all = decoder.decode(buf)
  const counts = [...all.matchAll(/\/Count\s+(\d+)/g)].map((m) => Number(m[1]))
  if (counts.length) return Math.max(...counts.filter((n) => Number.isFinite(n)))
  const pages = all.match(/\/Type\s*\/Page[^s]/g)
  if (pages?.length) return pages.length
  void head
  return 0
}

/** Collapses PDF whitespace noise into readable paragraphs. */
export function normalisePdfText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    // join hard-wrapped lines: a newline that is not followed by a blank line or a bullet stays a space
    .replace(/([a-z0-9,;:])\n([a-z0-9(])/g, '$1 $2')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}
