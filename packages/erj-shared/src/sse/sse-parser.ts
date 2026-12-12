/**
 * 无框架依赖的 SSE 流式行解析器
 * 兼容分块 UTF-8 文本、CRLF 换行、`: ping` 心跳注释帧及 `[DONE]` 终止符
 */
export interface SseLineParser {
  /** 推入一段新解码的文本分片 */
  push: (chunk: string) => void
  /** 流结束时冲刷末尾未换行残留 */
  flush: () => void
  /** 重置内部缓冲区 */
  reset: () => void
}

export function createSseParser(
  onData: (payload: string) => void,
  onDone?: () => void,
): SseLineParser {
  let buffer = ''

  const processLine = (rawLine: string): void => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (!line || line.startsWith(':')) {
      return
    }
    if (!line.startsWith('data:')) {
      return
    }
    const payload = line.slice(5).trim()
    if (!payload) {
      return
    }
    if (payload === '[DONE]') {
      onDone?.()
      return
    }
    onData(payload)
  }

  return {
    push(chunk: string) {
      if (!chunk) return
      buffer += chunk
      let newlineIdx = buffer.indexOf('\n')
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx)
        buffer = buffer.slice(newlineIdx + 1)
        processLine(line)
        newlineIdx = buffer.indexOf('\n')
      }
    },
    flush() {
      if (buffer.trim()) {
        processLine(buffer)
      }
      buffer = ''
    },
    reset() {
      buffer = ''
    },
  }
}
