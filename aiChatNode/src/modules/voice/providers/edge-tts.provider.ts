import type { Logger } from '@nestjs/common';
import { spawn } from 'child_process';
import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

/**
 * 格式化 Edge-TTS 异常为友好中文提示，避免暴露 Python 堆栈
 */
export function formatEdgeTtsError(rawStderr: string): string {
  if (!rawStderr) {
    return '语音合成失败，请稍后重试';
  }
  if (rawStderr.includes('NoAudioReceived')) {
    return '所选发音人不支持当前语言文本（如外语发音人无法朗读中文），建议选择中文或多语种发音人';
  }
  if (
    rawStderr.includes('WSServerHandshakeError') ||
    rawStderr.includes('403') ||
    rawStderr.includes('Unauthorized')
  ) {
    return '微软语音网络通道暂时繁忙，请稍后重试';
  }
  const cleanLines = rawStderr
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !line.startsWith('File ') &&
        !line.startsWith('Traceback') &&
        !line.startsWith('sys.exit') &&
        !line.startsWith('During handling') &&
        !line.includes('in _run_tts') &&
        !line.includes('in amain'),
    );
  const lastLine = cleanLines.reverse().find((line) => !line.startsWith('^'));
  return lastLine
    ? lastLine.replace(/^edge_tts\.exceptions\.\w+:\s*/, '')
    : '语音合成引擎异常，请检查发音人与文本配置';
}

/**
 * 使用系统 edge-tts 引擎执行零成本神经网络语音合成，并在外语发音人无法朗读中文时自动降级
 */
export async function synthesizeWithEdgeTts(params: {
  text: string;
  voiceId: string;
  speed: number;
  targetPath: string;
  logger: Logger;
}): Promise<void> {
  const { text, voiceId, speed, targetPath, logger } = params;
  const ratePercent = Math.round((speed - 1.0) * 100);
  const rateArg = ratePercent >= 0 ? `+${ratePercent}%` : `${ratePercent}%`;
  const chosenVoice =
    voiceId && voiceId.includes('Neural') ? voiceId : 'zh-CN-XiaoxiaoNeural';

  const tempTextPath = path.join(
    os.tmpdir(),
    `erj-edge-tts-${randomUUID()}.txt`,
  );
  await fs.writeFile(tempTextPath, text, 'utf8');

  const executeOnce = (voiceToUse: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      const isWindows = process.platform === 'win32';
      const cmd = isWindows ? 'edge-tts.exe' : 'edge-tts';
      const args = [
        '--file',
        tempTextPath,
        '--voice',
        voiceToUse,
        '--rate',
        rateArg,
        '--write-media',
        targetPath,
      ];
      const spawnEnv = {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8',
      };

      const child = spawn(cmd, args, {
        windowsHide: true,
        shell: false,
        env: spawnEnv,
      });

      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });

      child.on('error', (err) => {
        logger.warn(
          `直接执行 ${cmd} 失败: ${err.message}，尝试使用 Python 模块通道执行...`,
        );
        const pyCmd = isWindows ? 'python' : 'python3';
        const pyArgs = ['-m', 'edge_tts', ...args];
        const pyChild = spawn(pyCmd, pyArgs, {
          windowsHide: true,
          env: spawnEnv,
        });
        let pyStderr = '';
        pyChild.stderr.on('data', (chunk: Buffer) => {
          pyStderr += chunk.toString();
        });
        pyChild.on('error', (pyErr) => {
          reject(new Error(`无法启动 edge-tts 引擎: ${pyErr.message}`));
        });
        pyChild.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(formatEdgeTtsError(pyStderr)));
        });
      });

      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(formatEdgeTtsError(stderr)));
      });
    });
  };

  try {
    await executeOnce(chosenVoice);
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const hasChinese = /[\u4e00-\u9fa5]/.test(text);
    const isVoiceMismatch =
      errMsg.includes('不支持当前语言文本') ||
      errMsg.includes('NoAudioReceived');

    if (
      chosenVoice !== 'zh-CN-XiaoxiaoNeural' &&
      hasChinese &&
      isVoiceMismatch
    ) {
      logger.warn(
        `发音人 ${chosenVoice} 无法朗读中文文本，自动降级至默认精品普通话发音人 (zh-CN-XiaoxiaoNeural) 重试`,
      );
      await executeOnce('zh-CN-XiaoxiaoNeural');
      return;
    }
    throw err;
  } finally {
    await fs.unlink(tempTextPath).catch(() => undefined);
  }
}
