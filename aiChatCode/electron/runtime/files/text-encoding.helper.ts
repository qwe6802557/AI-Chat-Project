import fs from 'node:fs/promises'

export type WorkspaceTextEncoding =
  | 'utf-8'
  | 'utf-8-bom'
  | 'utf-16le'
  | 'utf-16be'
  | 'gb18030'

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])
const UTF16LE_BOM = Buffer.from([0xff, 0xfe])
const UTF16BE_BOM = Buffer.from([0xfe, 0xff])
const GB18030_FOUR_BYTE_MAX_INDEX = 126 * 10 * 126 * 10 - 1

let cachedGb18030TwoByteMap: Map<number, number> | null = null
let cachedGb18030FatalDecoder: TextDecoder | null = null

function getGb18030FatalDecoder(): TextDecoder {
  if (!cachedGb18030FatalDecoder) {
    cachedGb18030FatalDecoder = new TextDecoder('gb18030', { fatal: true })
  }
  return cachedGb18030FatalDecoder
}

/**
 * 惰性构建 Unicode 码点 -> GB18030 双字节序列逆映射表（复用运行时内置 ICU 数据，零外部依赖）
 */
function getGb18030TwoByteMap(): Map<number, number> {
  if (cachedGb18030TwoByteMap) return cachedGb18030TwoByteMap
  const decoder = getGb18030FatalDecoder()
  const map = new Map<number, number>()
  const pairBuf = new Uint8Array(2)
  for (let b1 = 0x81; b1 <= 0xfe; b1 += 1) {
    for (let b2 = 0x40; b2 <= 0xfe; b2 += 1) {
      if (b2 === 0x7f) continue
      pairBuf[0] = b1
      pairBuf[1] = b2
      try {
        const decoded = decoder.decode(pairBuf)
        if (decoded.length === 1) {
          const cp = decoded.codePointAt(0)
          if (cp !== undefined && !map.has(cp)) {
            map.set(cp, (b1 << 8) | b2)
          }
        }
      } catch {
        // 跳过未定义 GB18030 码位
      }
    }
  }
  cachedGb18030TwoByteMap = map
  return map
}

/**
 * 在 GB18030 单调递增四字节码位空间内执行二分查找编码
 */
function encodeGb18030FourByte(codePoint: number): Uint8Array {
  const decoder = getGb18030FatalDecoder()
  const buf = new Uint8Array(4)
  let lo = 0
  let hi = GB18030_FOUR_BYTE_MAX_INDEX
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    let rem = mid
    buf[3] = 0x30 + (rem % 10)
    rem = (rem / 10) | 0
    buf[2] = 0x81 + (rem % 126)
    rem = (rem / 126) | 0
    buf[1] = 0x30 + (rem % 10)
    buf[0] = 0x81 + ((rem / 10) | 0)
    try {
      const decoded = decoder.decode(buf)
      const got = decoded.codePointAt(0)
      if (got === codePoint) return buf
      if (got !== undefined && got < codePoint) lo = mid + 1
      else hi = mid - 1
    } catch {
      hi = mid - 1
    }
  }
  throw new Error(`无法以 GB18030 编码字符 U+${codePoint.toString(16).toUpperCase()}`)
}

/**
 * 判断字节流是否为二进制文件（UTF-16 BOM 文本不按 NUL 字节误判为二进制）
 */
export function looksLikeBinaryBuffer(buf: Buffer): boolean {
  if (buf.length >= 2) {
    const isUtf16Le = buf[0] === 0xff && buf[1] === 0xfe
    const isUtf16Be = buf[0] === 0xfe && buf[1] === 0xff
    if (isUtf16Le || isUtf16Be) return false
  }
  const sampleLen = Math.min(buf.length, 4096)
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) return true
  }
  return false
}

/**
 * 按 BOM 与 UTF-8 严格校验自动解码文本，支持 Windows 中文 GB18030/GBK 遗留文件无损读取
 */
export function decodeWorkspaceTextBuffer(buf: Buffer): {
  text: string
  encoding: WorkspaceTextEncoding
} {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: buf.subarray(3).toString('utf8'), encoding: 'utf-8-bom' }
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(buf.subarray(2)),
      encoding: 'utf-16le',
    }
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return {
      text: new TextDecoder('utf-16be').decode(buf.subarray(2)),
      encoding: 'utf-16be',
    }
  }
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buf)
    return { text: utf8, encoding: 'utf-8' }
  } catch {
    return { text: new TextDecoder('gb18030').decode(buf), encoding: 'gb18030' }
  }
}

/**
 * 按指定原始编码无损编码写回磁盘字节流，避免修改遗留文件时破坏原有编码或 BOM
 */
export function encodeWorkspaceTextBuffer(
  text: string,
  encoding: WorkspaceTextEncoding,
): Buffer {
  if (encoding === 'utf-8') {
    return Buffer.from(text, 'utf8')
  }
  if (encoding === 'utf-8-bom') {
    return Buffer.concat([UTF8_BOM, Buffer.from(text, 'utf8')])
  }
  if (encoding === 'utf-16le') {
    return Buffer.concat([UTF16LE_BOM, Buffer.from(text, 'utf16le')])
  }
  if (encoding === 'utf-16be') {
    const body = Buffer.from(text, 'utf16le')
    body.swap16()
    return Buffer.concat([UTF16BE_BOM, body])
  }

  const twoByteMap = getGb18030TwoByteMap()
  const out: number[] = []
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    if (cp === undefined) continue
    if (cp <= 0x7f) {
      out.push(cp)
      continue
    }
    const two = twoByteMap.get(cp)
    if (two !== undefined) {
      out.push(two >> 8, two & 0xff)
      continue
    }
    const four = encodeGb18030FourByte(cp)
    out.push(four[0], four[1], four[2], four[3])
  }
  return Buffer.from(out)
}

/**
 * 探测已有文本文件编码；文件不存在或为二进制时返回默认 utf-8
 */
export async function detectExistingFileEncoding(
  absPath: string,
): Promise<WorkspaceTextEncoding> {
  try {
    const buf = await fs.readFile(absPath)
    if (looksLikeBinaryBuffer(buf)) return 'utf-8'
    return decodeWorkspaceTextBuffer(buf).encoding
  } catch {
    return 'utf-8'
  }
}
