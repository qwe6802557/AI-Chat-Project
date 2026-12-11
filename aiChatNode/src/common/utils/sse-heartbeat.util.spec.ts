import { EventEmitter } from 'node:events';
import { startSseHeartbeat } from './sse-heartbeat.util';

class MockSseResponse extends EventEmitter {
  writableEnded = false;
  destroyed = false;
  chunks: string[] = [];
  flushCount = 0;

  write(chunk: string): boolean {
    this.chunks.push(chunk);
    return true;
  }

  flush(): void {
    this.flushCount += 1;
  }
}

describe('startSseHeartbeat (P1-1)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('按 15s 周期发送标准 SSE 注释心跳帧并触发 flush', () => {
    const res = new MockSseResponse();
    const stop = startSseHeartbeat(res, 15_000);

    jest.advanceTimersByTime(14_999);
    expect(res.chunks).toHaveLength(0);

    jest.advanceTimersByTime(1);
    expect(res.chunks).toEqual([': ping\n\n']);
    expect(res.flushCount).toBe(1);

    jest.advanceTimersByTime(15_000);
    expect(res.chunks).toEqual([': ping\n\n', ': ping\n\n']);
    expect(res.flushCount).toBe(2);

    stop();
    jest.advanceTimersByTime(30_000);
    expect(res.chunks).toHaveLength(2);
  });

  it('当响应连接触发 close 事件或 writableEnded 为 true 时自动停止心跳', () => {
    const res = new MockSseResponse();
    startSseHeartbeat(res, 5_000);

    jest.advanceTimersByTime(5_000);
    expect(res.chunks).toHaveLength(1);

    res.emit('close');
    jest.advanceTimersByTime(15_000);
    expect(res.chunks).toHaveLength(1);

    const res2 = new MockSseResponse();
    startSseHeartbeat(res2, 5_000);
    res2.writableEnded = true;
    jest.advanceTimersByTime(10_000);
    expect(res2.chunks).toHaveLength(0);
  });
});
