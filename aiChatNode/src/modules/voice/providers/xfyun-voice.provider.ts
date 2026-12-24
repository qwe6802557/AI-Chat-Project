import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { spawn } from 'child_process';

export interface XfyunCredentials {
  appId: string;
  apiSecret: string;
  apiKey: string;
}

interface XfyunTtsMessage {
  code: number;
  message?: string;
  data?: {
    audio?: string;
    status?: number;
  };
}

interface XfyunIatMessage {
  code: number;
  message?: string;
  data?: {
    status?: number;
    result?: {
      ws?: Array<{ cw: Array<{ w: string }> }>;
    };
  };
}

interface XfyunIatFrame {
  common?: { app_id: string };
  business?: {
    language: string;
    domain: string;
    accent: string;
    vad_eos: number;
    dwa: string;
  };
  data: {
    status: number;
    format: string;
    encoding: string;
    audio: string;
  };
}

/**
 * 构造科大讯飞 WebSocket HMAC-SHA256 鉴权连接地址
 */
function buildXfyunWsAuthUrl(
  host: string,
  requestPath: string,
  credentials: XfyunCredentials,
): string {
  const date = new Date().toUTCString();
  const requestLine = `GET ${requestPath} HTTP/1.1`;
  const signatureOrigin = `host: ${host}\ndate: ${date}\n${requestLine}`;
  const signature = crypto
    .createHmac('sha256', credentials.apiSecret)
    .update(signatureOrigin)
    .digest('base64');
  const authorizationOrigin = `api_key="${credentials.apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`;
  const authorization = Buffer.from(authorizationOrigin).toString('base64');
  return `wss://${host}${requestPath}?authorization=${encodeURIComponent(authorization)}&date=${encodeURIComponent(date)}&host=${host}`;
}

/**
 * 使用科大讯飞在线高保真语音合成 (TTS)
 */
export async function synthesizeWithXfyunTts(params: {
  text: string;
  voiceId: string;
  speed: number;
  targetPath: string;
  credentials: XfyunCredentials;
}): Promise<void> {
  const { text, voiceId, speed, targetPath, credentials } = params;
  const vcn = voiceId && voiceId !== 'default' ? voiceId : 'x4_xiaoyan';
  const url = buildXfyunWsAuthUrl('tts-api.xfyun.cn', '/v2/tts', credentials);
  const speedVal = Math.max(0, Math.min(100, Math.round(speed * 50)));

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const audioChunks: Buffer[] = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('科大讯飞语音合成服务响应超时'));
    }, 20000);

    const finalize = (fn: () => void) => {
      clearTimeout(timer);
      fn();
    };

    ws.onopen = () => {
      const payload = {
        common: { app_id: credentials.appId },
        business: {
          aue: 'lame',
          sfl: 1,
          auf: 'audio/L16;rate=16000',
          vcn,
          speed: speedVal,
          volume: 50,
          pitch: 50,
          bgs: 0,
          tte: 'UTF8',
        },
        data: {
          status: 2,
          text: Buffer.from(text).toString('base64'),
        },
      };
      ws.send(JSON.stringify(payload));
    };

    ws.onmessage = async (event) => {
      try {
        const res = JSON.parse(String(event.data)) as XfyunTtsMessage;
        if (res.code !== 0) {
          ws.close();
          finalize(() =>
            reject(
              new Error(`科大讯飞语音合成错误 (${res.code}): ${res.message}`),
            ),
          );
          return;
        }
        if (res.data?.audio) {
          audioChunks.push(Buffer.from(res.data.audio, 'base64'));
        }
        if (res.data?.status === 2) {
          const buffer = Buffer.concat(audioChunks);
          await fs.writeFile(targetPath, buffer);
          ws.close();
          finalize(resolve);
        }
      } catch (err) {
        finalize(() =>
          reject(err instanceof Error ? err : new Error(String(err))),
        );
      }
    };

    ws.onerror = () =>
      finalize(() => reject(new Error('科大讯飞语音合成 WebSocket 连接异常')));
  });
}

/**
 * 使用科大讯飞流式听写 IAT 执行语音识别（需本机 ffmpeg 将源音频转码为 16k PCM）
 */
export async function transcribeWithXfyunIat(params: {
  fileBuffer: Buffer;
  originalExt: string;
  uploadDir: string;
  credentials: XfyunCredentials;
}): Promise<string> {
  const { fileBuffer, originalExt, uploadDir, credentials } = params;
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const tempInput = path.join(uploadDir, `iat_in_${suffix}.${originalExt}`);
  const tempPcm = path.join(uploadDir, `iat_out_${suffix}.pcm`);
  await fs.writeFile(tempInput, fileBuffer);

  try {
    await new Promise<void>((resolve, reject) => {
      const ff = spawn('ffmpeg', [
        '-y',
        '-i',
        tempInput,
        '-f',
        's16le',
        '-acodec',
        'pcm_s16le',
        '-ar',
        '16000',
        '-ac',
        '1',
        tempPcm,
      ]);
      ff.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg 转码失败 (code ${code})`));
      });
      ff.on('error', (err) => reject(err));
    });

    const pcmBuffer = await fs.readFile(tempPcm);
    if (pcmBuffer.length === 0) {
      throw new Error('转换后的 PCM 音频数据为空');
    }

    const url = buildXfyunWsAuthUrl('iat-api.xfyun.cn', '/v2/iat', credentials);

    return await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(url);
      let transcribedText = '';
      let interval: ReturnType<typeof setInterval> | null = null;
      const timer = setTimeout(() => {
        if (interval) clearInterval(interval);
        ws.close();
        reject(new Error('科大讯飞语音听写服务响应超时'));
      }, 30000);

      const finalize = (fn: () => void) => {
        clearTimeout(timer);
        if (interval) clearInterval(interval);
        fn();
      };

      ws.onopen = () => {
        const frameSize = 1280;
        let offset = 0;
        interval = setInterval(() => {
          if (offset >= pcmBuffer.length) {
            if (interval) clearInterval(interval);
            try {
              ws.send(
                JSON.stringify({
                  data: {
                    status: 2,
                    format: 'audio/L16;rate=16000',
                    encoding: 'raw',
                    audio: '',
                  },
                }),
              );
            } catch {
              // 忽略结束帧发送时连接已关闭的异常
            }
            return;
          }

          const chunk = pcmBuffer.subarray(offset, offset + frameSize);
          const isFirst = offset === 0;
          offset += frameSize;
          const isLast = offset >= pcmBuffer.length;

          const frame: XfyunIatFrame = {
            data: {
              status: isFirst ? 0 : isLast ? 2 : 1,
              format: 'audio/L16;rate=16000',
              encoding: 'raw',
              audio: chunk.toString('base64'),
            },
          };

          if (isFirst) {
            frame.common = { app_id: credentials.appId };
            frame.business = {
              language: 'zh_cn',
              domain: 'iat',
              accent: 'mandarin',
              vad_eos: 5000,
              dwa: 'wpgs',
            };
          }

          try {
            ws.send(JSON.stringify(frame));
          } catch (err) {
            finalize(() =>
              reject(err instanceof Error ? err : new Error(String(err))),
            );
          }
        }, 40);
      };

      ws.onmessage = (event) => {
        try {
          const res = JSON.parse(String(event.data)) as XfyunIatMessage;
          if (res.code !== 0) {
            ws.close();
            finalize(() =>
              reject(
                new Error(`讯飞语音听写错误 (${res.code}): ${res.message}`),
              ),
            );
            return;
          }
          if (res.data?.result?.ws) {
            for (const word of res.data.result.ws) {
              for (const candidate of word.cw) {
                transcribedText += candidate.w;
              }
            }
          }
          if (res.data?.status === 2) {
            ws.close();
            finalize(() =>
              resolve(transcribedText.trim() || '未识别到清晰语音内容'),
            );
          }
        } catch (err) {
          finalize(() =>
            reject(err instanceof Error ? err : new Error(String(err))),
          );
        }
      };

      ws.onerror = () =>
        finalize(() =>
          reject(new Error('科大讯飞语音听写 WebSocket 连接异常')),
        );
    });
  } finally {
    await fs.unlink(tempInput).catch(() => undefined);
    await fs.unlink(tempPcm).catch(() => undefined);
  }
}
