import 'package:flutter/foundation.dart';

/// 全局 API 契约与服务常量
class ApiConstants {
  ApiConstants._();

  // API 服务基址（支持通过 --dart-define=API_BASE_URL 覆盖本地调试地址）
  static String get baseUrl {
    const envUrl = String.fromEnvironment('API_BASE_URL');
    if (envUrl.isNotEmpty) return envUrl;
    if (kDebugMode && kIsWeb) return 'http://localhost:3000';
    return 'https://aichat.yanggenbwebsite.site';
  }

  /// 将服务端返回的相对资产路径安全拼接为完整绝对 URL
  static String? resolveUrl(String? rawUrl) {
    final trimmed = rawUrl?.trim();
    if (trimmed == null || trimmed.isEmpty) return null;
    if (trimmed.startsWith('http://') ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('data:')) {
      return trimmed;
    }
    final normalizedBase = baseUrl.endsWith('/')
        ? baseUrl.substring(0, baseUrl.length - 1)
        : baseUrl;
    final normalizedPath = trimmed.startsWith('/') ? trimmed : '/$trimmed';
    return '$normalizedBase$normalizedPath';
  }

  // 认证链路端点
  static const String authLogin = '/auth/login';
  static const String authRegister = '/auth/register';
  static const String authEmailSend = '/auth/email/send';
  static const String authCaptcha = '/auth/captcha';
  static const String authLogout = '/auth/logout';
  static const String userAccount = '/user/account';
  static const String userProfile = '/user/account';

  // 对话与流式链路
  static const String chatCreate = '/chat/create';
  static const String chatStream = '/chat/stream';
  static const String chatSessions = '/chat-session';
  static const String chatHistory = '/chat-session/history';
  static String chatToolApprovalDecide(String approvalId) =>
      '/chat/approval/$approvalId/decide';
  static String chatSessionSteer(String sessionId) =>
      '/chat/sessions/$sessionId/steer';
  static String chatSessionCancel(String sessionId) =>
      '/chat/sessions/$sessionId/cancel';
  static String chatSessionStream(String sessionId) =>
      '/chat/sessions/$sessionId/stream';
  static const String chatActiveRuns = '/chat/runs/active';

  // 阶段 4：可视化工作流、Trace 观测与 IM 智能助理通道
  static const String workflows = '/workflows';
  static const String workflowsPublished = '/workflows/published';
  static const String traces = '/traces';
  static const String tracesStats = '/traces/stats';
  static const String channelRoles = '/channels/roles';
  static const String channelInstances = '/channels/instances';

  // ERJ Code 跨端远程控制面与离位审批中枢
  static const String codeControlOverview = '/code-control/overview';
  static const String codeControlEventsStream = '/code-control/events/stream';
  static String codeControlSessionDetail(String id) =>
      '/code-control/sessions/$id';
  static String codeControlApprovalDecide(String id) =>
      '/code-control/approvals/$id/decide';
  static String codeControlSessionSteer(String id) =>
      '/code-control/sessions/$id/steer';
  static String codeControlSessionStop(String id) =>
      '/code-control/sessions/$id/stop';
  static const String codeControlImPairCode =
      '/code-control/im-targets/pair-code';
  static String codeControlImTarget(String id) =>
      '/code-control/im-targets/$id';

  // 积分账本与模型配置
  static const String creditsBalance = '/credits/balance';
  static const String creditsRecords = '/credits/records';
  static const String aiModels = '/ai-model/list-active';

  // 语音服务链路
  static const String voiceVoices = '/voice/voices';
  static const String voiceTts = '/voice/tts';
  static const String voiceStt = '/voice/stt';
  static const String voiceHistory = '/voice/history';
  static const int voiceUnitCost = 20;

  // 视频服务链路
  static const String videoGenerations = '/videos/generations';
  static const String videoHistory = '/videos/history';
  static const String videoStatusPrefix = '/videos/status';
  static const String videoDeletePrefix = '/videos';
  static const int videoGenerationCost = 200;

  // 三层记忆引擎链路
  static const String memoryProfile = '/memory/profile';
  static const String memoryDaily = '/memory/daily';
  static const String memoryDistill = '/memory/distill';

  // 业务默认值与阈值
  static const String appVersion = '1.5.1';
  static const int appBuildNumber = 19;
  static const String defaultChatModel = 'deepseek/deepseek-v4.1-flash-1214';
  static const int chatMessageCost = 10;
  static const int imageGenerationCost = 100;

  // 合规备案信息
  static const String icpLicenseNumber = '蜀ICP备2026054363号-1';
  static const String icpOfficialUrl = 'https://beian.miit.gov.cn/';
}
