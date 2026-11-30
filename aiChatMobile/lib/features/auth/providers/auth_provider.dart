import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/dio_client.dart';
import '../../../core/storage/hive_storage_service.dart';
import '../../../core/storage/secure_storage_service.dart';
import '../data/auth_repository.dart';
import '../domain/user_model.dart';

enum AuthStatus { initial, authenticated, unauthenticated, loading, error }

class AuthState {
  final AuthStatus status;
  final UserModel? user;
  final String? errorMessage;

  const AuthState({
    this.status = AuthStatus.initial,
    this.user,
    this.errorMessage,
  });

  bool get isAuthenticated => status == AuthStatus.authenticated;

  AuthState copyWith({
    AuthStatus? status,
    UserModel? user,
    bool clearUser = false,
    String? errorMessage,
    bool clearError = false,
  }) {
    return AuthState(
      status: status ?? this.status,
      user: clearUser ? null : (user ?? this.user),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

final Provider<SecureStorageService> secureStorageProvider = Provider<SecureStorageService>((ref) {
  return SecureStorageService();
});

final Provider<DioClient> dioClientProvider = Provider<DioClient>((ref) {
  final storage = ref.watch(secureStorageProvider);
  return DioClient(
    storageService: storage,
    onUnauthorized: () {
      ref.read(authProvider.notifier).handleUnauthorized();
    },
  );
});

final Provider<AuthRepository> authRepositoryProvider = Provider<AuthRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return AuthRepository(client);
});

final StateNotifierProvider<AuthNotifier, AuthState> authProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  final repo = ref.watch(authRepositoryProvider);
  final storage = ref.watch(secureStorageProvider);
  final hiveStorage = ref.watch(hiveStorageServiceProvider);
  return AuthNotifier(repo, storage, hiveStorage: hiveStorage)..initialize();
});

/// 认证状态机管理
class AuthNotifier extends StateNotifier<AuthState> {
  final AuthRepository _repository;
  final SecureStorageService _storage;
  final HiveStorageService? _hiveStorage;

  AuthNotifier(
    this._repository,
    this._storage, {
    HiveStorageService? hiveStorage,
  })  : _hiveStorage = hiveStorage,
        super(const AuthState());

  Future<void> initialize() async {
    final token = await _storage.getToken();
    if (token == null || token.isEmpty) {
      state = state.copyWith(status: AuthStatus.unauthenticated);
      return;
    }

    // 1. 优先从本地读取已缓存的 UserModel，实现热重载/刷新时 0 毫秒恢复认证态，不闪退到登录页
    final cachedUser = await _storage.getCachedUser();
    if (cachedUser != null) {
      state = state.copyWith(
        status: AuthStatus.authenticated,
        user: cachedUser,
      );
    } else {
      state = state.copyWith(status: AuthStatus.authenticated);
    }

    // 2. 静默校验并更新最新用户资料与积分快照
    try {
      final user = await _repository.getUserProfile();
      await _storage.saveCachedUser(user);
      state = state.copyWith(
        status: AuthStatus.authenticated,
        user: user,
      );
    } catch (e) {
      // 3. 只有明确服务器返回 401（未授权/Token无效）时才清除本地凭据与该账号离线缓存
      if (e is DioException && e.response?.statusCode == 401) {
        final expiredUserId = state.user?.id ?? await _storage.getUserId();
        await _storage.clearAuthCredentials();
        await _hiveStorage?.clearUserCache(expiredUserId);
        state = state.copyWith(status: AuthStatus.unauthenticated, clearUser: true);
      } else if (cachedUser != null) {
        state = state.copyWith(status: AuthStatus.authenticated, user: cachedUser);
      }
    }
  }

  Future<void> _persistSession(
    AuthResponse res, {
    required String username,
    required String password,
    required bool rememberAccount,
  }) async {
    final previousUserId = state.user?.id ?? await _storage.getUserId();
    if (previousUserId != null && previousUserId != res.user.id) {
      await _hiveStorage?.clearUserCache(previousUserId);
    }

    await _storage.saveAuthCredentials(
      token: res.token,
      userId: res.user.id,
      username: res.user.username,
    );
    await _storage.saveCachedUser(res.user);
    if (rememberAccount) {
      await _storage.saveSavedAccount(username: username, password: password);
    } else {
      await _storage.clearSavedAccount();
    }

    state = state.copyWith(
      status: AuthStatus.authenticated,
      user: res.user,
      clearError: true,
    );
  }

  Future<void> login({
    required String username,
    required String password,
    required String captcha,
    required String captchaId,
    bool rememberAccount = true,
  }) async {
    state = state.copyWith(status: AuthStatus.loading, clearError: true);

    try {
      final res = await _repository.login(
        username: username,
        password: password,
        captcha: captcha,
        captchaId: captchaId,
      );

      await _persistSession(
        res,
        username: username,
        password: password,
        rememberAccount: rememberAccount,
      );
    } catch (e) {
      state = state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceAll('Exception: ', ''),
      );
      rethrow;
    }
  }

  /// 提交注册并在成功后自动登录写入会话
  Future<void> register({
    required String username,
    required String password,
    required String email,
    required String emailCode,
  }) async {
    state = state.copyWith(status: AuthStatus.loading, clearError: true);

    try {
      final res = await _repository.register(
        username: username,
        password: password,
        email: email,
        emailCode: emailCode,
      );

      await _persistSession(
        res,
        username: username.trim(),
        password: password,
        rememberAccount: true,
      );
    } catch (e) {
      state = state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceAll('Exception: ', ''),
      );
      rethrow;
    }
  }

  Future<void> logout() async {
    final outgoingUserId = state.user?.id ?? await _storage.getUserId();
    await _storage.clearAuthCredentials();
    await _hiveStorage?.clearUserCache(outgoingUserId);
    state = state.copyWith(
      status: AuthStatus.unauthenticated,
      clearUser: true,
      clearError: true,
    );
  }

  void handleUnauthorized() {
    state = state.copyWith(
      status: AuthStatus.unauthenticated,
      clearUser: true,
    );
  }
}
