import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AiModelService } from '../ai-provider/ai-model.service';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { AIClientService } from '../chat/services/ai-client.service';
import { EmbeddingService } from '../knowledge-base/services/embedding.service';
import type { GatewayClientPrincipal } from './guards/gateway-auth.guard';
import { OpenaiGatewayService } from './openai-gateway.service';

describe('OpenaiGatewayService.handleEmbeddings', () => {
  const aiClientService = {} as unknown as AIClientService;
  const aiModelService = {} as unknown as AiModelService;

  const personalPrincipal: GatewayClientPrincipal = {
    id: 'user-1',
    username: 'alice',
    role: 'user',
    isGatewayClient: true,
    isLegacyKey: false,
    apiKeyId: 'key-123',
    keyPrefix: 'sk-erj-abcd',
    allowedModels: null,
    rpmLimit: 60,
    creditLimit: null,
    creditsUsed: 0,
    clientIp: '127.0.0.1',
  };

  it('单条字符串走 embedQuery 双级缓存并返回标准 OpenAI 向量结构（个人 Key 0 积分统计）', async () => {
    const vec = Array.from({ length: 1024 }, (_, idx) => (idx === 0 ? 1 : 0));
    const embedQueryMock = jest.fn().mockResolvedValue(vec);
    const embedDocumentsMock = jest.fn();
    const recordKeyUsageMock = jest.fn().mockResolvedValue(undefined);
    const embeddingService = {
      embedQuery: embedQueryMock,
      embedDocuments: embedDocumentsMock,
    } as unknown as EmbeddingService;
    const apiKeysService = {
      recordKeyUsage: recordKeyUsageMock,
    } as unknown as ApiKeysService;

    const service = new OpenaiGatewayService(
      aiClientService,
      aiModelService,
      undefined,
      apiKeysService,
      undefined,
      embeddingService,
    );

    const res = await service.handleEmbeddings(
      { model: 'BAAI/bge-m3', input: '云笔记语义向量检索' },
      personalPrincipal,
    );

    expect(embedQueryMock).toHaveBeenCalledWith('云笔记语义向量检索');
    expect(embedDocumentsMock).not.toHaveBeenCalled();
    expect(res.object).toBe('list');
    expect(res.model).toBe('BAAI/bge-m3');
    expect(res.data).toHaveLength(1);
    expect(res.data[0].embedding).toHaveLength(1024);
    expect(recordKeyUsageMock).toHaveBeenCalledWith('key-123', {
      creditsDelta: 0,
      promptTokens: 5,
      completionTokens: 0,
      clientIp: '127.0.0.1',
    });
  });

  it('数组输入走 embedDocuments 批量接口，并在空输入或超 64 条时返回 400', async () => {
    const embedQueryMock = jest.fn();
    const embedDocumentsMock = jest.fn().mockResolvedValue([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);
    const embeddingService = {
      embedQuery: embedQueryMock,
      embedDocuments: embedDocumentsMock,
    } as unknown as EmbeddingService;

    const service = new OpenaiGatewayService(
      aiClientService,
      aiModelService,
      undefined,
      undefined,
      undefined,
      embeddingService,
    );

    const res = await service.handleEmbeddings({
      input: ['文本一', '文本二'],
    });
    expect(embedDocumentsMock).toHaveBeenCalledWith(['文本一', '文本二'], 16);
    expect(res.data.map((d) => d.index)).toEqual([0, 1]);

    await expect(service.handleEmbeddings({ input: '' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.handleEmbeddings({ input: [] })).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.handleEmbeddings({ input: Array(65).fill('a') }),
    ).rejects.toThrow(BadRequestException);
  });

  it('未注入 EmbeddingService 时抛出 503', async () => {
    const service = new OpenaiGatewayService(aiClientService, aiModelService);
    await expect(service.handleEmbeddings({ input: 'hello' })).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
