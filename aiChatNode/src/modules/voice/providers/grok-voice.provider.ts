import * as fs from 'fs/promises';
import type { VoiceItem } from '../constants/voice-catalog.constants';

export interface UpstreamVoiceConfig {
  baseUrl: string;
  apiKey?: string;
}

/**
 * 拉取上游 Grok 语音接口的音色列表，失败时返回 null 由调用方回退本地缓存
 */
export async function fetchUpstreamGrokVoices(
  model: string,
  config: UpstreamVoiceConfig,
): Promise<VoiceItem[] | null> {
  const url = `${config.baseUrl}/tts/voices?model=${encodeURIComponent(model)}`;
  const res = await fetch(url, {
    headers: {
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    },
    signal: AbortSignal.timeout(1500),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { voices?: VoiceItem[] };
  return Array.isArray(data.voices) && data.voices.length > 0
    ? data.voices
    : null;
}

/**
 * 调用上游 Grok TTS 接口并将合成的 mp3 音频流写入目标路径
 */
export async function synthesizeWithUpstreamGrokTts(params: {
  model: string;
  text: string;
  voiceId: string;
  language: string;
  speed: number;
  targetPath: string;
  config: UpstreamVoiceConfig;
}): Promise<void> {
  const { config } = params;
  const response = await fetch(`${config.baseUrl}/tts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    },
    signal: AbortSignal.timeout(35000),
    body: JSON.stringify({
      model: params.model,
      text: params.text,
      voice_id: params.voiceId,
      language: params.language,
      speed: params.speed,
      output_format: { codec: 'mp3' },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    if (response.status === 429 || errText.includes('quota_exhausted')) {
      throw new Error('上游语音账号额度已耗尽，正在排队恢复，请稍后再试');
    }
    if (response.status === 503 || errText.includes('upstream_unavailable')) {
      throw new Error('上游语音通道暂时不可用，请稍后再试');
    }
    throw new Error(`上游语音合成异常 (${response.status}): ${errText}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength === 0) {
    throw new Error('上游返回音频数据为空');
  }
  await fs.writeFile(params.targetPath, buffer);
}

/**
 * 调用上游 Grok STT 接口执行音频文件转文字
 */
export async function transcribeWithUpstreamGrokStt(params: {
  file: Express.Multer.File;
  ext: string;
  model: string;
  language: string;
  config: UpstreamVoiceConfig;
}): Promise<{ text: string; duration: number | null }> {
  const { file, ext, model, language, config } = params;
  const formData = new FormData();
  formData.append(
    'file',
    new Blob([new Uint8Array(file.buffer)], {
      type: file.mimetype || 'audio/mpeg',
    }),
    file.originalname || `audio.${ext}`,
  );
  formData.append('model', model);
  formData.append('language', language);

  const response = await fetch(`${config.baseUrl}/stt`, {
    method: 'POST',
    headers: {
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    },
    body: formData,
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`上游语音识别异常 (${response.status}): ${errText}`);
  }

  const result = (await response.json()) as {
    text?: string;
    duration?: number;
  };
  return {
    text: result.text?.trim() || '',
    duration: result.duration || null,
  };
}
