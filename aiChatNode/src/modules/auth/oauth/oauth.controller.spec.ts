import { ResponseDto } from '../../../common/dto/response.dto';
import { OAuthController } from './oauth.controller';
import type { OAuthService } from './oauth.service';

describe('OAuthController', () => {
  const mockOAuthService = {
    getAuthorizeUrl: jest.fn(),
    handleCallback: jest.fn(),
  } as unknown as jest.Mocked<OAuthService>;

  const controller = new OAuthController(mockOAuthService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('wraps getAuthorizeUrl in ResponseDto so TransformInterceptor does not double-wrap', async () => {
    const payload = {
      platform: 'qq',
      url: 'http://localhost:5173/oauth/mock-auth?platform=qq&state=test-state',
      state: 'test-state',
      isMock: true,
    };
    mockOAuthService.getAuthorizeUrl.mockResolvedValueOnce(payload);

    const res = await controller.getAuthorizeUrl('qq');

    expect(res).toBeInstanceOf(ResponseDto);
    expect(res).toEqual({
      code: 0,
      data: payload,
      message: '获取授权链接成功',
    });
  });

  it('wraps handleCallback in ResponseDto so TransformInterceptor does not double-wrap', async () => {
    const session = {
      token: 'jwt-token',
      user: {
        id: 'user-1',
        username: 'qq_user',
        email: null,
        role: 'user',
        isActive: true,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
      },
    };
    mockOAuthService.handleCallback.mockResolvedValueOnce(session as any);

    const res = await controller.handleCallback({
      platform: 'qq',
      code: 'mock_code_123',
      state: 'state-123',
    });

    expect(res).toBeInstanceOf(ResponseDto);
    expect(res).toEqual({
      code: 0,
      data: session,
      message: '登录成功',
    });
  });
});
