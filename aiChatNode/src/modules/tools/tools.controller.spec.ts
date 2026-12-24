import { UnauthorizedException } from '@nestjs/common';
import { ToolsController } from './tools.controller';
import type { ToolRegistryService } from './tools.registry.service';

describe('ToolsController', () => {
  const listToolsMock = jest.fn();
  const executeMock = jest.fn();

  const mockRegistry = {
    listTools: listToolsMock,
    executeTool: executeMock,
  } as unknown as ToolRegistryService;

  let controller: ToolsController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new ToolsController(mockRegistry);
  });

  it('lists registered tools from ToolRegistryService', () => {
    listToolsMock.mockReturnValue([{ name: 'calculator', title: '计算器' }]);
    const result = controller.listTools();
    expect(result).toHaveLength(1);
    expect(listToolsMock).toHaveBeenCalledTimes(1);
  });

  it('forwards authenticated user context and pptStyle on executeTool', async () => {
    executeMock.mockResolvedValue({
      id: 'exec-1',
      name: 'generate_presentation',
      title: 'PPT 生成引擎',
      callType: 'user_preset',
      args: {},
      result: { status: 'success', output: {}, durationMs: 12 },
      createdAt: '2026-12-21T00:00:00.000Z',
    });

    await controller.executeTool(
      {
        name: 'generate_presentation',
        args: { mode: 'create' },
        sessionId: 'sess-1',
        toolCallId: 'call-1',
        pptStyle: { theme: 'obsidian_slate', visualMode: 'editorial' },
      },
      'user-42',
    );

    expect(executeMock).toHaveBeenCalledWith(
      'generate_presentation',
      { mode: 'create' },
      {
        userId: 'user-42',
        sessionId: 'sess-1',
        toolCallId: 'call-1',
        pptStyle: { theme: 'obsidian_slate', visualMode: 'editorial' },
      },
    );
  });

  it('rejects unauthenticated executeTool calls', async () => {
    await expect(
      controller.executeTool({ name: 'calculator', args: {} }, ''),
    ).rejects.toThrow(UnauthorizedException);
    expect(executeMock).not.toHaveBeenCalled();
  });
});
