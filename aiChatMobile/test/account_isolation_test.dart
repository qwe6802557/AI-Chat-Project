import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hive/hive.dart';
import 'package:ai_chat_mobile/core/network/connectivity_provider.dart';
import 'package:ai_chat_mobile/core/network/dio_client.dart';
import 'package:ai_chat_mobile/core/router/app_router.dart';
import 'package:ai_chat_mobile/core/storage/hive_storage_service.dart';
import 'package:ai_chat_mobile/core/storage/secure_storage_service.dart';
import 'package:ai_chat_mobile/features/auth/data/auth_repository.dart';
import 'package:ai_chat_mobile/features/auth/domain/user_model.dart';
import 'package:ai_chat_mobile/features/auth/providers/auth_provider.dart';
import 'package:ai_chat_mobile/features/chat/domain/chat_message_model.dart';
import 'package:ai_chat_mobile/features/chat/domain/chat_session_model.dart';
import 'package:ai_chat_mobile/features/chat/providers/chat_provider.dart';
import 'package:ai_chat_mobile/features/explore/providers/explore_provider.dart';
import 'package:ai_chat_mobile/features/knowledge_base/providers/knowledge_base_providers.dart';
import 'package:ai_chat_mobile/features/memory/providers/memory_providers.dart';
import 'package:ai_chat_mobile/features/video/providers/video_provider.dart';

typedef _StubHandler = Future<ResponseBody> Function(RequestOptions options);

class _StubHttpClientAdapter implements HttpClientAdapter {
  final _StubHandler handler;

  _StubHttpClientAdapter(this.handler);

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    return handler(options);
  }

  @override
  void close({bool force = false}) {}
}

class _StubConnectivity implements Connectivity {
  @override
  Future<List<ConnectivityResult>> checkConnectivity() async =>
      const [ConnectivityResult.wifi];

  @override
  Stream<List<ConnectivityResult>> get onConnectivityChanged =>
      const Stream.empty();
}

class _InMemorySecureStorage extends SecureStorageService {
  String? _token;
  String? _userId;
  String? _username;
  UserModel? _cachedUser;
  Map<String, String>? _savedAccount;

  @override
  Future<void> saveAuthCredentials({
    required String token,
    required String userId,
    required String username,
  }) async {
    _token = token;
    _userId = userId;
    _username = username;
  }

  @override
  Future<String?> getToken() async => _token;

  @override
  Future<String?> getUserId() async => _userId;

  @override
  Future<String?> getUsername() async => _username;

  @override
  Future<void> saveCachedUser(UserModel user) async {
    _cachedUser = user;
  }

  @override
  Future<UserModel?> getCachedUser() async => _cachedUser;

  @override
  Future<void> saveSavedAccount({
    required String username,
    required String password,
  }) async {
    _savedAccount = {'username': username, 'password': password};
  }

  @override
  Future<Map<String, String>?> getSavedAccount() async => _savedAccount;

  @override
  Future<void> clearSavedAccount() async {
    _savedAccount = null;
  }

  @override
  Future<void> clearAuthCredentials() async {
    _token = null;
    _userId = null;
    _username = null;
    _cachedUser = null;
  }
}

ResponseBody _jsonResponse(Map<String, dynamic> body, {int statusCode = 200}) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    },
  );
}

Map<String, dynamic> _userJson({
  required String id,
  required String username,
  int remaining = 2000,
}) {
  return {
    'id': id,
    'username': username,
    'email': '$username@example.com',
    'role': 'user',
    'credits': {
      'total': 2000,
      'consumed': 2000 - remaining,
      'remaining': remaining,
      'reserved': 0,
    },
  };
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('多账号离线缓存与状态隔离测试', () {
    late Directory tempDir;
    late HiveStorageService hiveStorage;

    setUp(() async {
      tempDir = Directory.systemTemp.createTempSync('account_isolation_test_');
      hiveStorage = HiveStorageService();
    });

    tearDown(() async {
      await Hive.close();
      if (tempDir.existsSync()) {
        tempDir.deleteSync(recursive: true);
      }
    });

    test('HiveStorageService 按 userId 隔离会话、消息与离线队列，并在 init 时清理遗留全局旧缓存', () async {
      // 模拟历史版本未隔离前写入的全局脏缓存
      Hive.init(tempDir.path);
      final sessionsBox = await Hive.openBox('chat_sessions_box');
      final messagesBox = await Hive.openBox('chat_messages_box');
      final offlineBox = await Hive.openBox('offline_queue_box');
      await sessionsBox.put('cached_sessions', '[{"id":"legacy-sess"}]');
      await messagesBox.put('messages_legacy-sess', '[{"id":"legacy-msg"}]');
      await offlineBox.put('legacy-offline-1', '{"id":"legacy-offline-1"}');
      await Hive.close();

      await hiveStorage.init(tempDir.path);

      // 历史未分区脏缓存应已在 init 时清除
      expect(hiveStorage.getSessions(userId: 'user-a'), isEmpty);
      expect(hiveStorage.getSessions(userId: 'user-b'), isEmpty);
      expect(hiveStorage.getMessages('legacy-sess', userId: 'user-a'), isEmpty);
      expect(hiveStorage.getOfflineQueue(userId: 'user-a'), isEmpty);

      final now = DateTime.now();
      final sessionA = ChatSessionModel(
        id: 'sess-a',
        title: '账号 A 会话',
        createdAt: now,
        updatedAt: now,
      );
      final msgA = ChatMessageModel(
        id: 'msg-a-1',
        sessionId: 'sess-a',
        role: 'user',
        content: '账号 A 的私密消息',
        createdAt: now,
      );
      final offlineA = ChatMessageModel(
        id: 'offline-a-1',
        sessionId: 'sess-a',
        role: 'user',
        content: '账号 A 离线消息',
        status: MessageStatus.failedOffline,
        createdAt: now,
      );

      await hiveStorage.saveSessions([sessionA], userId: 'user-a');
      await hiveStorage.saveMessages('sess-a', [msgA], userId: 'user-a');
      await hiveStorage.enqueueOfflineMessage(offlineA, userId: 'user-a');

      // 账号 B 不得读取到账号 A 的任何缓存
      expect(hiveStorage.getSessions(userId: 'user-b'), isEmpty);
      expect(hiveStorage.getMessages('sess-a', userId: 'user-b'), isEmpty);
      expect(hiveStorage.getOfflineQueue(userId: 'user-b'), isEmpty);

      // 仅清理账号 A 缓存，不影响其他账号
      final sessionB = ChatSessionModel(
        id: 'sess-b',
        title: '账号 B 会话',
        createdAt: now,
        updatedAt: now,
      );
      await hiveStorage.saveSessions([sessionB], userId: 'user-b');
      await hiveStorage.clearUserCache('user-a');

      expect(hiveStorage.getSessions(userId: 'user-a'), isEmpty);
      expect(hiveStorage.getMessages('sess-a', userId: 'user-a'), isEmpty);
      expect(hiveStorage.getOfflineQueue(userId: 'user-a'), isEmpty);
      expect(hiveStorage.getSessions(userId: 'user-b').map((s) => s.id), ['sess-b']);
    });

    test('AuthNotifier logout 与 handleUnauthorized 彻底清空内存 user 及对应离线缓存', () async {
      await hiveStorage.init(tempDir.path);
      final secureStorage = _InMemorySecureStorage();
      final dioClient = DioClient(
        storageService: secureStorage,
        customDio: Dio()
          ..httpClientAdapter = _StubHttpClientAdapter((options) async {
            if (options.path.contains('/auth/login')) {
              return _jsonResponse({
                'code': 0,
                'data': {
                  'token': 'token-a',
                  'user': _userJson(id: 'user-a', username: 'alice', remaining: 1500),
                },
              });
            }
            if (options.path.contains('/auth/register')) {
              return _jsonResponse({
                'code': 0,
                'data': {
                  'token': 'token-b',
                  'user': _userJson(id: 'user-b', username: 'bob', remaining: 2000),
                },
              });
            }
            return _jsonResponse({'code': 0, 'data': {}});
          }),
      );

      final authNotifier = AuthNotifier(
        AuthRepository(dioClient),
        secureStorage,
        hiveStorage: hiveStorage,
      );

      await authNotifier.login(
        username: 'alice',
        password: 'Password123',
        captcha: '1234',
        captchaId: 'cap-1',
      );
      expect(authNotifier.state.user?.id, 'user-a');

      final now = DateTime.now();
      await hiveStorage.saveSessions(
        [ChatSessionModel(id: 'sess-a', title: 'A', createdAt: now, updatedAt: now)],
        userId: 'user-a',
      );

      await authNotifier.logout();
      expect(authNotifier.state.status, AuthStatus.unauthenticated);
      expect(authNotifier.state.user, isNull);
      expect(hiveStorage.getSessions(userId: 'user-a'), isEmpty);

      // 再次登录后测试 handleUnauthorized 同样清空内存 user
      await authNotifier.login(
        username: 'alice',
        password: 'Password123',
        captcha: '1234',
        captchaId: 'cap-1',
      );
      expect(authNotifier.state.user?.id, 'user-a');

      await hiveStorage.saveSessions(
        [ChatSessionModel(id: 'sess-a', title: 'A', createdAt: now, updatedAt: now)],
        userId: 'user-a',
      );
      authNotifier.handleUnauthorized();
      expect(authNotifier.state.status, AuthStatus.unauthenticated);
      expect(authNotifier.state.user, isNull);

      // 不经 logout 直接注册切号至 user-b，旧账号 user-a 缓存亦应被清理
      await authNotifier.register(
        username: 'bob',
        password: 'Password123',
        email: 'bob@example.com',
        emailCode: '654321',
      );
      expect(authNotifier.state.user?.id, 'user-b');
      expect(hiveStorage.getSessions(userId: 'user-a'), isEmpty);
    });

    test('新注册账号切换进入后不显示上一账号聊天记录，且知识库与记忆库状态同步复位', () async {
      await hiveStorage.init(tempDir.path);
      final secureStorage = _InMemorySecureStorage();
      final now = DateTime.now();

      // 预先写入上一账号 user-a 的本地会话与消息缓存
      await hiveStorage.saveSessions(
        [
          ChatSessionModel(
            id: 'sess-a',
            title: '上一账号历史对话',
            createdAt: now,
            updatedAt: now,
          ),
        ],
        userId: 'user-a',
      );
      await hiveStorage.saveMessages(
        'sess-a',
        [
          ChatMessageModel(
            id: 'msg-a-1',
            sessionId: 'sess-a',
            role: 'user',
            content: '上一账号问候',
            createdAt: now,
          ),
          ChatMessageModel(
            id: 'msg-a-2',
            sessionId: 'sess-a',
            role: 'assistant',
            content: '上一账号 AI 回复',
            model: 'spark-x2.6-4b',
            createdAt: now,
          ),
        ],
        userId: 'user-a',
      );

      final dioClient = DioClient(
        storageService: secureStorage,
        customDio: Dio()
          ..httpClientAdapter = _StubHttpClientAdapter((options) async {
            final auth = options.headers['Authorization'] as String? ?? '';
            final isUserB = auth.contains('token-b');

            if (options.path.contains('/auth/login')) {
              return _jsonResponse({
                'code': 0,
                'data': {
                  'token': 'token-a',
                  'user': _userJson(id: 'user-a', username: 'alice', remaining: 1400),
                },
              });
            }
            if (options.path.contains('/auth/register')) {
              return _jsonResponse({
                'code': 0,
                'data': {
                  'token': 'token-b',
                  'user': _userJson(id: 'user-b', username: 'qnewuser', remaining: 2000),
                },
              });
            }
            if (options.path.contains('/chat/session/list')) {
              if (isUserB) {
                return _jsonResponse({'code': 0, 'data': []});
              }
              return _jsonResponse({
                'code': 0,
                'data': [
                  {
                    'id': 'sess-a',
                    'title': '上一账号历史对话',
                    'createdAt': now.toIso8601String(),
                    'updatedAt': now.toIso8601String(),
                  }
                ],
              });
            }
            if (options.path.contains('/chat/session/messages')) {
              if (isUserB) {
                return _jsonResponse({'code': 403, 'message': 'Forbidden'}, statusCode: 403);
              }
              return _jsonResponse({
                'code': 0,
                'data': {
                  'messages': [
                    {
                      'id': 'turn-1',
                      'userMessage': '上一账号问候',
                      'aiMessage': '上一账号 AI 回复',
                      'model': 'spark-x2.6-4b',
                      'createdAt': now.toIso8601String(),
                    }
                  ],
                },
              });
            }
            if (options.path.contains('/knowledge-bases')) {
              return _jsonResponse({
                'code': 0,
                'data': isUserB
                    ? []
                    : [
                        {
                          'id': 'kb-a',
                          'name': '账号 A 知识库',
                          'createdAt': now.toIso8601String(),
                          'updatedAt': now.toIso8601String(),
                        }
                      ],
              });
            }
            if (options.path.contains('/ai-models')) {
              return _jsonResponse({'code': 0, 'data': []});
            }
            if (options.path.contains('/videos/history') ||
                options.path.contains('/images/history') ||
                options.path.contains('/voice/')) {
              return _jsonResponse({'code': 0, 'data': []});
            }
            return _jsonResponse({'code': 0, 'data': {}});
          }),
      );

      final container = ProviderContainer(
        overrides: [
          hiveStorageServiceProvider.overrideWithValue(hiveStorage),
          secureStorageProvider.overrideWithValue(secureStorage),
          dioClientProvider.overrideWithValue(dioClient),
          connectivityProvider.overrideWith(
            (ref) => ConnectivityNotifier(_StubConnectivity()),
          ),
        ],
      );
      addTearDown(container.dispose);

      // 挂载根路由监听器与 chatProvider 监听，模拟真实应用中全局 Provider 随 userId 变更联动重置
      container.read(routerNotifierProvider);
      final chatSub = container.listen(chatProvider, (_, __) {});
      addTearDown(chatSub.close);

      // 登录账号 A 并触发聊天、知识库、记忆库状态加载
      await container.read(authProvider.notifier).login(
            username: 'alice',
            password: 'Password123',
            captcha: '1234',
            captchaId: 'cap-1',
          );
      container.read(videoProvider);
      container.read(exploreProvider);
      await container.read(knowledgeBasesProvider.future);
      container.read(memoryVaultProvider.notifier).setSearchKeyword('账号A关键词');
      await Future<void>.delayed(const Duration(milliseconds: 50));

      expect(container.read(chatProvider).activeSessionId, 'sess-a');
      expect(container.read(chatProvider).messages.length, 2);
      expect(container.read(knowledgeBasesProvider).valueOrNull?.length, 1);
      expect(container.read(memoryVaultProvider).searchKeyword, '账号A关键词');

      // 账号 A 退出登录
      await container.read(authProvider.notifier).logout();
      await Future<void>.delayed(const Duration(milliseconds: 30));
      expect(container.read(authProvider).user, isNull);
      expect(container.read(chatProvider).sessions, isEmpty);
      expect(container.read(chatProvider).messages, isEmpty);

      // 即使人为在新账号名下残存了脏预置会话，服务端返回空列表也必须彻底清零
      await hiveStorage.saveSessions(
        [
          ChatSessionModel(
            id: 'stale-sess',
            title: '意外脏会话',
            createdAt: now,
            updatedAt: now,
          ),
        ],
        userId: 'user-b',
      );
      await hiveStorage.saveMessages(
        'stale-sess',
        [
          ChatMessageModel(
            id: 'stale-msg',
            sessionId: 'stale-sess',
            role: 'assistant',
            content: '不应显示的旧消息',
            createdAt: now,
          ),
        ],
        userId: 'user-b',
      );

      // 注册新账号 B
      await container.read(authProvider.notifier).register(
            username: 'qnewuser',
            password: 'Password123',
            email: 'qnewuser@example.com',
            emailCode: '888888',
          );
      await Future<void>.delayed(const Duration(milliseconds: 80));

      final chatB = container.read(chatProvider);
      expect(chatB.creditsRemaining, 2000);
      expect(chatB.sessions, isEmpty);
      expect(chatB.activeSessionId, isNull);
      expect(chatB.messages, isEmpty);

      // 知识库与记忆库状态同步随 userId 切号归零隔离
      final kbB = await container.read(knowledgeBasesProvider.future);
      expect(kbB, isEmpty);
      expect(container.read(memoryVaultProvider).searchKeyword, isEmpty);
    });
  });
}
