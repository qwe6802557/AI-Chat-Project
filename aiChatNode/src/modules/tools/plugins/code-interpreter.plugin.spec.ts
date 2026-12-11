import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { CodeInterpreterPlugin } from './code-interpreter.plugin';

describe('CodeInterpreterPlugin P0 安全沙箱隔离', () => {
  let plugin: CodeInterpreterPlugin;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    plugin = new CodeInterpreterPlugin();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('不向子进程泄露宿主机数据库密码、JWT 密钥与模型 API Key，且沙箱内正常计算可用', async () => {
    process.env.DB_PASSWORD = 'prod-pg-super-secret';
    process.env.JWT_SECRET = 'prod-jwt-super-secret';
    process.env.OPENAI_API_KEY = 'sk-prod-openai-secret';
    process.env.ALIYUN_ACCESS_KEY_SECRET = 'aliyun-secret-key';

    const result = await plugin.execute({
      language: 'javascript',
      code: `
        const fs = require('fs');
        fs.writeFileSync('note.txt', 'sandbox-ok', 'utf8');
        console.log(JSON.stringify({
          db: process.env.DB_PASSWORD || null,
          jwt: process.env.JWT_SECRET || null,
          openai: process.env.OPENAI_API_KEY || null,
          aliyun: process.env.ALIYUN_ACCESS_KEY_SECRET || null,
          fileContent: fs.readFileSync('note.txt', 'utf8'),
          answer: 21 * 2
        }));
      `,
    });

    expect(result.status).toBe('success');
    const parsed = JSON.parse(
      (result.output as { stdout: string }).stdout.trim(),
    ) as Record<string, unknown>;
    expect(parsed).toEqual({
      db: null,
      jwt: null,
      openai: null,
      aliyun: null,
      fileContent: 'sandbox-ok',
      answer: 42,
    });
  });

  it('启用 Node 原生权限沙箱后阻断越界读取沙箱外部敏感文件与派生子进程', async () => {
    const outsideFile = path.join(
      os.tmpdir(),
      `outside_secret_${Date.now()}.txt`,
    );
    fs.writeFileSync(outsideFile, 'TOP_SECRET_HOST_DATA', 'utf8');

    try {
      const readRes = await plugin.execute({
        language: 'javascript',
        code: `
          const fs = require('fs');
          console.log(fs.readFileSync(${JSON.stringify(outsideFile)}, 'utf8'));
        `,
      });
      expect(readRes.status).toBe('error');
      expect(String(readRes.error)).toMatch(
        /ERR_ACCESS_DENIED|Access to this API has been restricted/i,
      );

      const spawnRes = await plugin.execute({
        language: 'javascript',
        code: `
          const { execSync } = require('child_process');
          console.log(execSync('whoami').toString());
        `,
      });
      expect(spawnRes.status).toBe('error');
      expect(String(spawnRes.error)).toMatch(
        /ERR_ACCESS_DENIED|Access to this API has been restricted/i,
      );
    } finally {
      fs.rmSync(outsideFile, { force: true });
    }
  });
});
