import {
  SHORT_CODE_ALPHABET,
  formatImApprovalPushMessage,
  formatImSessionTerminalPushMessage,
  formatImStatusDigestMessage,
  generatePairCode,
  generateShortCode,
  parseCodeControlImCommand,
} from './code-control-command.helper';

describe('code-control-command.helper', () => {
  it('generates unambiguous short codes and 6-digit pair codes', () => {
    for (let i = 0; i < 40; i++) {
      const shortCode = generateShortCode(4);
      expect(shortCode).toHaveLength(4);
      for (const ch of shortCode) {
        expect(SHORT_CODE_ALPHABET).toContain(ch);
      }
      expect(shortCode).not.toMatch(/[0O1I]/);
    }
    const pairCode = generatePairCode();
    expect(pairCode).toMatch(/^\d{6}$/);
  });

  it('parses Chinese and English bind/unbind/status commands', () => {
    expect(parseCodeControlImCommand('/code bind 839204')).toEqual({
      kind: 'bind',
      pairCode: '839204',
    });
    expect(parseCodeControlImCommand('/绑定编码 120456')).toEqual({
      kind: 'bind',
      pairCode: '120456',
    });
    expect(parseCodeControlImCommand('/code unbind')).toEqual({
      kind: 'unbind',
    });
    expect(parseCodeControlImCommand('/解绑编码')).toEqual({
      kind: 'unbind',
    });
    expect(parseCodeControlImCommand('/code')).toEqual({ kind: 'status' });
    expect(parseCodeControlImCommand('/编码')).toEqual({ kind: 'status' });
    expect(parseCodeControlImCommand('/tasks')).toEqual({ kind: 'status' });
    expect(parseCodeControlImCommand('普通聊天消息')).toBeNull();
    expect(parseCodeControlImCommand('/memo 云笔记速记')).toBeNull();
  });

  it('parses approve/reject/steer/stop with optional shortCode and # prefix', () => {
    expect(parseCodeControlImCommand('/ok')).toEqual({ kind: 'approve' });
    expect(parseCodeControlImCommand('/批准 k7m2')).toEqual({
      kind: 'approve',
      shortCode: 'K7M2',
    });
    expect(parseCodeControlImCommand('/ok #k7m2')).toEqual({
      kind: 'approve',
      shortCode: 'K7M2',
    });
    expect(parseCodeControlImCommand('/no K7M2 改用 Vitest')).toEqual({
      kind: 'reject',
      shortCode: 'K7M2',
      explicitShortCode: false,
      note: '改用 Vitest',
      rawTail: 'K7M2 改用 Vitest',
    });
    expect(parseCodeControlImCommand('/no #K7M2 风险过高')).toEqual({
      kind: 'reject',
      shortCode: 'K7M2',
      explicitShortCode: true,
      note: '风险过高',
      rawTail: '#K7M2 风险过高',
    });
    expect(parseCodeControlImCommand('/no jest 单测还没跑')).toEqual({
      kind: 'reject',
      shortCode: 'JEST',
      explicitShortCode: false,
      note: '单测还没跑',
      rawTail: 'jest 单测还没跑',
    });
    expect(parseCodeControlImCommand('/拒绝 不要执行删除')).toEqual({
      kind: 'reject',
      note: '不要执行删除',
      rawTail: '不要执行删除',
    });
    expect(parseCodeControlImCommand('/steer Q8W3 优先修复类型报错')).toEqual({
      kind: 'steer',
      targetCode: 'Q8W3',
      explicitTargetCode: false,
      restMessage: '优先修复类型报错',
      rawTail: 'Q8W3 优先修复类型报错',
    });
    expect(parseCodeControlImCommand('/steer #Q8W3 改用方案B')).toEqual({
      kind: 'steer',
      targetCode: 'Q8W3',
      explicitTargetCode: true,
      restMessage: '改用方案B',
      rawTail: '#Q8W3 改用方案B',
    });
    expect(parseCodeControlImCommand('/干预 跳过 e2e 先跑单测')).toEqual({
      kind: 'steer',
      rawTail: '跳过 e2e 先跑单测',
    });
    expect(parseCodeControlImCommand('/stop q8w3')).toEqual({
      kind: 'stop',
      targetCode: 'Q8W3',
    });
    expect(parseCodeControlImCommand('/stop #q8w3')).toEqual({
      kind: 'stop',
      targetCode: 'Q8W3',
    });
    expect(parseCodeControlImCommand('/停止')).toEqual({ kind: 'stop' });
  });

  it('formats approval, terminal and status digests without emojis', () => {
    const emojiPattern = /\p{Extended_Pictographic}/u;
    const toolText = formatImApprovalPushMessage({
      device: { deviceName: 'WORKSTATION-WIN11' },
      session: {
        title: '重构支付网关',
        projectName: 'aiChatNode',
        shortCode: 'Q8W3',
      },
      approval: {
        shortCode: 'K7M2',
        approvalType: 'tool',
        toolName: 'run_command',
        title: '执行数据库迁移脚本',
        riskLevel: 'high',
        riskReason: '修改表结构',
        payload: { command: 'npm run migration:run' },
      },
    });
    expect(toolText).toContain('#K7M2');
    expect(toolText).toContain('/ok K7M2');
    expect(toolText).not.toMatch(emojiPattern);

    const planText = formatImApprovalPushMessage({
      device: { deviceName: 'WORKSTATION-WIN11' },
      session: {
        title: '重构支付网关',
        projectName: 'aiChatNode',
        shortCode: 'Q8W3',
      },
      approval: {
        shortCode: 'P4N9',
        approvalType: 'plan',
        toolName: null,
        title: '分步落地远程控制面',
        riskLevel: 'medium',
        riskReason: null,
        payload: {
          steps: ['建表迁移', '编写控制面服务'],
          verificationCommand: 'npm test',
        },
      },
    });
    expect(planText).toContain('#P4N9');
    expect(planText).toContain('npm test');
    expect(planText).not.toMatch(emojiPattern);

    const terminalText = formatImSessionTerminalPushMessage({
      device: { deviceName: 'WORKSTATION-WIN11' },
      session: {
        title: '重构支付网关',
        projectName: 'aiChatNode',
        shortCode: 'Q8W3',
        status: 'done',
        lastError: null,
        summaryPayload: {
          latestSummary: '全部单测通过',
          changedFiles: [{ path: 'a.ts', additions: 10, deletions: 2 }],
        },
      },
    });
    expect(terminalText).toContain('变更文件：1 个');
    expect(terminalText).not.toMatch(emojiPattern);

    const digestText = formatImStatusDigestMessage({
      onlineDevices: [{ deviceName: 'DEV-PC', activeWorkspace: 'D:\\repo' }],
      activeSessions: [
        {
          shortCode: 'Q8W3',
          title: '实现控制面',
          projectName: 'aiChatNode',
          status: 'running',
        },
      ],
      pendingApprovals: [
        {
          shortCode: 'K7M2',
          title: '执行命令',
          approvalType: 'tool',
        },
      ],
    });
    expect(digestText).toContain('DEV-PC');
    expect(digestText).toContain('#K7M2');
    expect(digestText).not.toMatch(emojiPattern);
  });
});
