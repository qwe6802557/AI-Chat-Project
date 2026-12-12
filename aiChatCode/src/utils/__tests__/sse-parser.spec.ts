import { describe, expect, it } from 'vitest'
import { createSseParser } from '@erj/shared'

describe('createSseParser', () => {
  it('正确处理分片换行、CRLF、心跳注释帧与 [DONE] 终止符', () => {
    const payloads: string[] = []
    let doneCount = 0
    const parser = createSseParser(
      (payload) => payloads.push(payload),
      () => {
        doneCount += 1
      },
    )

    parser.push(': ping\r\n\r\ndata: {"type":"answer')
    parser.push('_delta","content":"你好"}\r\n\r\ndata: [DONE]\n\n')
    parser.flush()

    expect(payloads).toEqual(['{"type":"answer_delta","content":"你好"}'])
    expect(doneCount).toBe(1)
  })
})
