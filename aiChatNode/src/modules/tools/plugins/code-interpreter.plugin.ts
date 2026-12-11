import { Injectable, Logger } from '@nestjs/common';
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { randomUUID } from 'crypto';
import type {
  IToolPlugin,
  ToolExecutionResult,
  ToolMetadata,
  ToolRiskEvaluation,
} from '../types/tools.types';

@Injectable()
export class CodeInterpreterPlugin implements IToolPlugin {
  private readonly logger = new Logger(CodeInterpreterPlugin.name);
  private readonly timeoutMs = 10000;
  private readonly maxOutputChars = 50000;

  readonly metadata: ToolMetadata = {
    id: 'code_interpreter',
    name: 'code_interpreter',
    title: '代码解释器',
    description:
      '在安全受限沙箱中运行 Python 或 JavaScript 代码，返回执行输出、计算结果或数据分析日志',
    icon: 'code',
    category: 'data',
    supportsPresetMode: true,
    supportsFunctionCall: true,
    riskLevel: 'high',
    parametersSchema: {
      type: 'object',
      properties: {
        language: {
          type: 'string',
          enum: ['python', 'javascript'],
          description: '执行语言，支持 python 或 javascript',
        },
        code: {
          type: 'string',
          description: '待运行的完整代码脚本',
        },
      },
      required: ['language', 'code'],
    },
  };

  /**
   * 执行沙箱代码
   */
  /**
   * 动态评估执行风险
   */
  evaluateRisk(args: Record<string, any>): ToolRiskEvaluation {
    const code = typeof args.code === 'string' ? args.code : '';
    const dangerousPatterns = [
      /import\s+(os|sys|subprocess|shutil|socket|pty)/i,
      /child_process|fs|net|dgram|cluster/i,
      /eval\(|exec\(|Function\(|process\./i,
      /open\([^)]+['"][wa\+]/i,
      /rmdir|unlink|rm\s+-rf|del\s+/i,
    ];
    const isDangerous = dangerousPatterns.some((pattern) => pattern.test(code));

    return {
      level: 'high',
      requiresApproval: true,
      reason: isDangerous
        ? '检测到底层系统操作、进程交互或高危函数指令，必须授权后执行'
        : '沙箱代码执行涉及动态脚本运行，需授权确认',
    };
  }

  async execute(args: Record<string, any>): Promise<ToolExecutionResult> {
    const startTime = Date.now();
    const language = (args.language || 'python').toLowerCase();
    const code = typeof args.code === 'string' ? args.code : '';

    if (!code.trim()) {
      return {
        status: 'error',
        output: null,
        error: '执行代码不能为空',
        durationMs: Date.now() - startTime,
      };
    }

    const rawSandboxDir = path.join(
      os.tmpdir(),
      'aichat_sandbox',
      randomUUID(),
    );
    let sandboxDir = rawSandboxDir;
    try {
      fs.mkdirSync(rawSandboxDir, { recursive: true });
      sandboxDir = fs.realpathSync(rawSandboxDir);
      const filename = language === 'javascript' ? 'script.js' : 'script.py';
      const scriptPath = path.join(sandboxDir, filename);
      fs.writeFileSync(scriptPath, code, 'utf-8');

      const isJs = language === 'javascript';
      const executable = isJs
        ? process.execPath
        : process.platform === 'win32'
          ? 'python'
          : 'python3';
      const execArgs = this.buildExecutionArgs(isJs, scriptPath, sandboxDir);

      const runResult = await this.runProcess(executable, execArgs, sandboxDir);
      const durationMs = Date.now() - startTime;

      return {
        status: runResult.exitCode === 0 ? 'success' : 'error',
        output: {
          language,
          stdout: runResult.stdout.slice(0, this.maxOutputChars),
          stderr: runResult.stderr.slice(0, this.maxOutputChars),
          exitCode: runResult.exitCode,
        },
        rawOutput: runResult.stdout || runResult.stderr,
        error:
          runResult.exitCode === 0
            ? undefined
            : runResult.stderr || `进程异常退出 (code: ${runResult.exitCode})`,
        durationMs,
      };
    } catch (error: any) {
      return {
        status: 'error',
        output: null,
        error: error.message || '代码沙箱运行异常',
        durationMs: Date.now() - startTime,
      };
    } finally {
      try {
        fs.rmSync(sandboxDir, { recursive: true, force: true });
      } catch (e) {
        this.logger.warn(`清理临时沙箱目录失败: ${sandboxDir}`);
      }
    }
  }

  /**
   * 构造纯净的最小沙箱环境变量白名单，严禁向子进程泄露宿主机数据库与云服务密钥
   */
  buildSanitizedEnv(sandboxDir: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH || '',
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
      HOME: sandboxDir,
      USERPROFILE: sandboxDir,
      TMPDIR: sandboxDir,
      TEMP: sandboxDir,
      TMP: sandboxDir,
      PYTHONUNBUFFERED: '1',
      PYTHONDONTWRITEBYTECODE: '1',
      NO_COLOR: '1',
    };

    if (process.platform === 'win32') {
      if (process.env.SYSTEMROOT) env.SYSTEMROOT = process.env.SYSTEMROOT;
      if (process.env.WINDIR) env.WINDIR = process.env.WINDIR;
      if (process.env.COMSPEC) env.COMSPEC = process.env.COMSPEC;
      if (process.env.PATHEXT) env.PATHEXT = process.env.PATHEXT;
    }

    return env;
  }

  /**
   * 为 Node.js 开启原生权限模型（限制读写范围至临时沙箱目录并默认阻断子进程/Worker 逃逸）
   */
  private buildExecutionArgs(
    isJs: boolean,
    scriptPath: string,
    sandboxDir: string,
  ): string[] {
    if (!isJs) {
      return ['-B', scriptPath];
    }

    const [major = 0, minor = 0] = process.versions.node
      .split('.')
      .map((n) => Number(n));
    const execDir = path.dirname(process.execPath);

    if (
      major >= 24 ||
      (major === 23 && minor >= 5) ||
      (major === 22 && minor >= 13)
    ) {
      return [
        '--permission',
        `--allow-fs-read=${sandboxDir}`,
        `--allow-fs-read=${execDir}`,
        `--allow-fs-write=${sandboxDir}`,
        '--max-old-space-size=128',
        scriptPath,
      ];
    }

    if (major >= 20) {
      return [
        '--experimental-permission',
        `--allow-fs-read=${sandboxDir}`,
        `--allow-fs-read=${execDir}`,
        `--allow-fs-write=${sandboxDir}`,
        '--max-old-space-size=128',
        scriptPath,
      ];
    }

    return ['--max-old-space-size=128', scriptPath];
  }

  /**
   * 强制终止超时子进程及其派生进程树
   */
  private terminateProcessTree(
    childPid: number | undefined,
    fallbackKill: () => void,
  ): void {
    if (!childPid) {
      fallbackKill();
      return;
    }
    if (process.platform === 'win32') {
      try {
        const killer = spawn(
          'taskkill',
          ['/pid', String(childPid), '/T', '/F'],
          {
            windowsHide: true,
            stdio: 'ignore',
          },
        );
        killer.unref();
      } catch {
        fallbackKill();
      }
      return;
    }
    try {
      process.kill(-childPid, 'SIGKILL');
    } catch {
      fallbackKill();
    }
  }

  /**
   * 子进程运行与超时控制
   */
  private runProcess(
    executable: string,
    args: string[],
    cwd: string,
  ): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
    return new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const child = spawn(executable, args, {
        cwd,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: this.buildSanitizedEnv(cwd),
      });

      const timer = setTimeout(() => {
        timedOut = true;
        this.terminateProcessTree(child.pid, () => {
          child.kill('SIGKILL');
        });
      }, this.timeoutMs);

      child.stdout.on('data', (chunk) => {
        if (stdout.length < this.maxOutputChars) {
          stdout += chunk.toString();
        }
      });

      child.stderr.on('data', (chunk) => {
        if (stderr.length < this.maxOutputChars) {
          stderr += chunk.toString();
        }
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        if (timedOut) {
          resolve({
            stdout,
            stderr:
              stderr +
              `\n[运行超时] 执行时间超过 ${this.timeoutMs / 1000} 秒，已被终止`,
            exitCode: -1,
          });
        } else {
          resolve({ stdout, stderr, exitCode: code });
        }
      });
    });
  }
}
