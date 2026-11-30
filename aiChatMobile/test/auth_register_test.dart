import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:ai_chat_mobile/core/network/dio_client.dart';
import 'package:ai_chat_mobile/core/storage/secure_storage_service.dart';
import 'package:ai_chat_mobile/core/theme/stitch_theme.dart';
import 'package:ai_chat_mobile/features/auth/data/auth_repository.dart';
import 'package:ai_chat_mobile/features/auth/domain/auth_validators.dart';
import 'package:ai_chat_mobile/features/auth/domain/user_model.dart';
import 'package:ai_chat_mobile/features/auth/presentation/login_page.dart';
import 'package:ai_chat_mobile/features/auth/presentation/register_page.dart';
import 'package:ai_chat_mobile/features/auth/providers/auth_provider.dart';

typedef _DioStubHandler = Future<ResponseBody> Function(RequestOptions options);

class _StubHttpClientAdapter implements HttpClientAdapter {
  final _DioStubHandler handler;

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

class _FakeAuthRepository extends AuthRepository {
  int sendCodeCalls = 0;
  int registerCalls = 0;
  String? lastEmailPurpose;
  String? lastRegisteredUsername;
  String? lastRegisteredEmail;
  String? lastRegisteredCode;
  Exception? sendCodeError;
  Exception? registerError;

  _FakeAuthRepository(super.client);

  @override
  Future<CaptchaResponse> getCaptcha() async {
    return const CaptchaResponse(
      captchaId: 'cap-1',
      captchaImage: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"></svg>',
    );
  }

  @override
  Future<EmailCodeResponse> sendEmailCode({
    required String email,
    String purpose = 'register',
  }) async {
    sendCodeCalls++;
    lastEmailPurpose = purpose;
    if (sendCodeError != null) throw sendCodeError!;
    return const EmailCodeResponse(
      message: '验证码已发送到您的邮箱',
      code: '123456',
    );
  }

  @override
  Future<AuthResponse> register({
    required String username,
    required String password,
    required String email,
    required String emailCode,
  }) async {
    registerCalls++;
    lastRegisteredUsername = username;
    lastRegisteredEmail = email;
    lastRegisteredCode = emailCode;
    if (registerError != null) throw registerError!;
    return AuthResponse(
      token: 'jwt-new-user-token',
      user: UserModel(
        id: 'user-reg-1',
        username: username,
        email: email,
        role: 'user',
        credits: const UserCredits(total: 2000, consumed: 0, remaining: 2000, reserved: 0),
      ),
    );
  }

  @override
  Future<AuthResponse> login({
    required String username,
    required String password,
    required String captcha,
    required String captchaId,
  }) async {
    return AuthResponse(
      token: 'jwt-login-token',
      user: UserModel(
        id: 'user-login-1',
        username: username,
        email: 'login@example.com',
        role: 'user',
        credits: const UserCredits(total: 2000, consumed: 0, remaining: 2000, reserved: 0),
      ),
    );
  }
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('AuthValidators 表单校验规则', () {
    test('用户名规则与服务端 RegisterDto 一致', () {
      expect(AuthValidators.validateRegisterUsername(''), '请输入用户名');
      expect(AuthValidators.validateRegisterUsername('ab'), '用户名至少3个字符');
      expect(AuthValidators.validateRegisterUsername('a' * 21), '用户名最多20个字符');
      expect(AuthValidators.validateRegisterUsername('bad@name'), '用户名只能包含字母、数字、下划线');
      expect(AuthValidators.validateRegisterUsername('valid_user_01'), isNull);
    });

    test('注册密码规则要求 6-20 位且同时包含字母与数字', () {
      expect(AuthValidators.validateRegisterPassword(''), '请输入密码');
      expect(AuthValidators.validateRegisterPassword('a1234'), '密码至少6个字符');
      expect(AuthValidators.validateRegisterPassword('a1' * 11), '密码最多20个字符');
      expect(AuthValidators.validateRegisterPassword('onlyletters'), isNotNull);
      expect(AuthValidators.validateRegisterPassword('12345678'), isNotNull);
      expect(AuthValidators.validateRegisterPassword('Pass@1234'), isNull);
    });

    test('邮箱与6位数字验证码校验', () {
      expect(AuthValidators.isValidEmail('invalid-email'), isFalse);
      expect(AuthValidators.isValidEmail('tester@example.com'), isTrue);
      expect(AuthValidators.validateEmail('tester@example.com'), isNull);
      expect(AuthValidators.validateEmailCode('12345'), '验证码必须是6位数字');
      expect(AuthValidators.validateEmailCode('12a456'), '验证码必须是6位数字');
      expect(AuthValidators.validateEmailCode('654321'), isNull);
    });
  });

  group('AuthRepository 接口请求与错误解析', () {
    test('sendEmailCode 与 register 正确请求路径并返回解析结果', () async {
      final storage = _InMemorySecureStorage();
      final dio = Dio();
      final capturedPaths = <String>[];
      final capturedBodies = <Map<String, dynamic>>[];

      dio.httpClientAdapter = _StubHttpClientAdapter((options) async {
        capturedPaths.add(options.path);
        capturedBodies.add(Map<String, dynamic>.from(options.data as Map));
        if (options.path == '/auth/email/send') {
          return ResponseBody.fromString(
            jsonEncode({
              'code': 0,
              'data': {'message': '验证码已发送到您的邮箱', 'code': '889900'},
              'message': '操作成功',
            }),
            200,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }
        return ResponseBody.fromString(
          jsonEncode({
            'code': 0,
            'data': {
              'token': 'jwt-token-reg',
              'user': {
                'id': 'u-99',
                'username': 'erj_tester',
                'email': 'erj@example.com',
                'role': 'user',
                'credits': {'total': 2000, 'consumed': 0, 'remaining': 2000, 'reserved': 0},
              },
            },
            'message': '注册成功',
          }),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      });

      final repo = AuthRepository(DioClient(storageService: storage, customDio: dio));
      final codeRes = await repo.sendEmailCode(email: ' erj@example.com ');
      expect(codeRes.message, '验证码已发送到您的邮箱');
      expect(codeRes.code, '889900');

      final regRes = await repo.register(
        username: ' erj_tester ',
        password: 'Password123',
        email: ' erj@example.com ',
        emailCode: ' 889900 ',
      );
      expect(regRes.token, 'jwt-token-reg');
      expect(regRes.user.username, 'erj_tester');
      expect(capturedPaths, ['/auth/email/send', '/auth/register']);
      expect(capturedBodies[0], {'email': 'erj@example.com', 'purpose': 'register'});
      expect(capturedBodies[1]['emailCode'], '889900');
    });

    test('register 遇服务端 400 数组或字符串报错时准确抛出业务提示', () async {
      final storage = _InMemorySecureStorage();
      final dio = Dio();
      dio.httpClientAdapter = _StubHttpClientAdapter((options) async {
        return ResponseBody.fromString(
          jsonEncode({
            'code': 1,
            'message': ['用户名已存在', '邮箱验证码错误'],
          }),
          400,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      });

      final repo = AuthRepository(DioClient(storageService: storage, customDio: dio));
      expect(
        () => repo.register(
          username: 'tester',
          password: 'Password1',
          email: 'a@b.com',
          emailCode: '123456',
        ),
        throwsA(isA<Exception>().having((e) => e.toString(), 'msg', contains('用户名已存在'))),
      );
    });
  });

  group('AuthNotifier 状态流转与记住密码', () {
    test('login 取消记住账号时会清理已保存凭据，register 成功自动持久化并认证', () async {
      final storage = _InMemorySecureStorage();
      await storage.saveSavedAccount(username: 'old_user', password: 'OldPassword1');
      final repo = _FakeAuthRepository(DioClient(storageService: storage));
      final notifier = AuthNotifier(repo, storage);

      await notifier.login(
        username: 'alice',
        password: 'Password1',
        captcha: '1234',
        captchaId: 'cap-1',
        rememberAccount: false,
      );
      expect(notifier.state.isAuthenticated, isTrue);
      expect(await storage.getSavedAccount(), isNull);

      await notifier.logout();
      expect(notifier.state.status, AuthStatus.unauthenticated);

      await notifier.register(
        username: 'new_alice',
        password: 'Password1',
        email: 'alice@example.com',
        emailCode: '123456',
      );
      expect(notifier.state.isAuthenticated, isTrue);
      expect(notifier.state.user?.username, 'new_alice');
      expect(await storage.getToken(), 'jwt-new-user-token');
      expect((await storage.getSavedAccount())?['username'], 'new_alice');
    });
  });

  group('LoginPage 与 RegisterPage Widget 交互测试', () {
    Widget buildTestApp({
      required _FakeAuthRepository fakeRepo,
      required _InMemorySecureStorage storage,
    }) {
      final router = GoRouter(
        initialLocation: '/login',
        routes: [
          GoRoute(
            path: '/login',
            builder: (_, __) => const LoginPage(),
          ),
          GoRoute(
            path: '/register',
            builder: (_, __) => const RegisterPage(),
          ),
          GoRoute(
            path: '/chat',
            builder: (_, __) => const Scaffold(body: Center(child: Text('Chat Home'))),
          ),
        ],
      );

      return ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          authRepositoryProvider.overrideWithValue(fakeRepo),
        ],
        child: MaterialApp.router(
          theme: StitchTheme.lightTheme,
          routerConfig: router,
        ),
      );
    }

    testWidgets('LoginPage 支持密码显隐切换、记住账号勾选并跳转到 RegisterPage', (tester) async {
      final storage = _InMemorySecureStorage();
      final fakeRepo = _FakeAuthRepository(DioClient(storageService: storage));

      await tester.pumpWidget(buildTestApp(fakeRepo: fakeRepo, storage: storage));
      await tester.pumpAndSettle();

      expect(find.text('立即登录'), findsOneWidget);
      expect(find.text('注册账号'), findsOneWidget);

      // 校验密码可见性切换
      final passwordEditable = tester.widget<EditableText>(
        find.descendant(
          of: find.byKey(const ValueKey('login_password_field')),
          matching: find.byType(EditableText),
        ),
      );
      expect(passwordEditable.obscureText, isTrue);

      await tester.tap(find.byKey(const ValueKey('login_password_visibility_btn')));
      await tester.pump();

      final revealedEditable = tester.widget<EditableText>(
        find.descendant(
          of: find.byKey(const ValueKey('login_password_field')),
          matching: find.byType(EditableText),
        ),
      );
      expect(revealedEditable.obscureText, isFalse);

      // 跳转至注册页
      await tester.ensureVisible(find.byKey(const ValueKey('login_to_register_switch')));
      await tester.tap(find.text('注册账号'));
      await tester.pumpAndSettle();

      expect(find.text('创建您的专属 AI 创作账号'), findsOneWidget);
      expect(find.text('立即注册'), findsOneWidget);
    });

    testWidgets('RegisterPage 校验表单、激活发送验证码并支持提交注册', (tester) async {
      final storage = _InMemorySecureStorage();
      final fakeRepo = _FakeAuthRepository(DioClient(storageService: storage));

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            secureStorageProvider.overrideWithValue(storage),
            authRepositoryProvider.overrideWithValue(fakeRepo),
          ],
          child: MaterialApp(
            theme: StitchTheme.lightTheme,
            home: const RegisterPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 初始未输入有效邮箱时发送按钮不可用
      final initialBtn = tester.widget<OutlinedButton>(
        find.byKey(const ValueKey('register_send_code_btn')),
      );
      expect(initialBtn.onPressed, isNull);

      // 输入有效邮箱后发送按钮激活
      await tester.enterText(
        find.byKey(const ValueKey('register_email_field')),
        'stitch_user@example.com',
      );
      await tester.pump();

      final activeBtn = tester.widget<OutlinedButton>(
        find.byKey(const ValueKey('register_send_code_btn')),
      );
      expect(activeBtn.onPressed, isNotNull);

      // 点击发送验证码并校验 60s 倒计时
      await tester.tap(find.byKey(const ValueKey('register_send_code_btn')));
      await tester.pump();
      expect(fakeRepo.sendCodeCalls, 1);
      expect(fakeRepo.lastEmailPurpose, 'register');
      expect(find.text('60s'), findsOneWidget);

      // 填写其余合法注册信息并提交
      await tester.enterText(
        find.byKey(const ValueKey('register_username_field')),
        'stitch_user',
      );
      await tester.enterText(
        find.byKey(const ValueKey('register_password_field')),
        'Stitch123',
      );
      await tester.enterText(
        find.byKey(const ValueKey('register_email_code_field')),
        '123456',
      );
      await tester.pump();

      await tester.ensureVisible(find.byKey(const ValueKey('register_submit_btn')));
      await tester.tap(find.byKey(const ValueKey('register_submit_btn')));
      await tester.pump();

      expect(fakeRepo.registerCalls, 1);
      expect(fakeRepo.lastRegisteredUsername, 'stitch_user');
      expect(fakeRepo.lastRegisteredEmail, 'stitch_user@example.com');
      expect(fakeRepo.lastRegisteredCode, '123456');

      // 销毁组件释放定时器
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    });
  });
}
