import 'package:dio/dio.dart';
import '../../../core/constants/api_constants.dart';
import '../../../core/network/dio_client.dart';
import '../domain/user_model.dart';

/// 验证码接口响应实体
class CaptchaResponse {
  final String captchaId;
  final String captchaImage;

  const CaptchaResponse({
    required this.captchaId,
    required this.captchaImage,
  });

  factory CaptchaResponse.fromJson(Map<String, dynamic> json) {
    return CaptchaResponse(
      captchaId: json['captchaId'] as String,
      captchaImage: json['captchaImage'] as String,
    );
  }
}

/// 登录成功响应实体
class AuthResponse {
  final String token;
  final UserModel user;

  const AuthResponse({
    required this.token,
    required this.user,
  });

  factory AuthResponse.fromJson(Map<String, dynamic> json) {
    return AuthResponse(
      token: json['token'] as String,
      user: UserModel.fromJson(json['user'] as Map<String, dynamic>),
    );
  }
}

/// 邮件验证码发送响应实体
class EmailCodeResponse {
  final String message;
  final String? code;

  const EmailCodeResponse({
    required this.message,
    this.code,
  });

  factory EmailCodeResponse.fromJson(Map<String, dynamic> json) {
    return EmailCodeResponse(
      message: (json['message'] as String?) ?? '验证码已发送到您的邮箱',
      code: json['code'] as String?,
    );
  }
}

/// 认证仓储层实现
class AuthRepository {
  final DioClient _client;

  AuthRepository(this._client);

  Map<String, dynamic> _extractDataMap(dynamic data, String fallbackMessage) {
    if (data is Map<String, dynamic> && data['code'] == 0 && data['data'] is Map<String, dynamic>) {
      return data['data'] as Map<String, dynamic>;
    }
    final serverMessage = data is Map<String, dynamic> ? data['message'] : null;
    throw Exception(serverMessage ?? fallbackMessage);
  }

  String _extractDioErrorMessage(DioException error, String fallbackMessage) {
    final data = error.response?.data;
    if (data is Map) {
      final msg = data['message'];
      if (msg is String && msg.trim().isNotEmpty) {
        return msg.trim();
      }
      if (msg is List && msg.isNotEmpty) {
        return msg.map((item) => item.toString()).join('；');
      }
    }
    return error.message ?? fallbackMessage;
  }

  Future<CaptchaResponse> getCaptcha() async {
    final response = await _client.dio.get(ApiConstants.authCaptcha);
    final payload = _extractDataMap(response.data, '获取验证码失败');
    return CaptchaResponse.fromJson(payload);
  }

  Future<AuthResponse> login({
    required String username,
    required String password,
    required String captcha,
    required String captchaId,
  }) async {
    try {
      final response = await _client.dio.post(
        ApiConstants.authLogin,
        data: {
          'username': username,
          'password': password,
          'captcha': captcha,
          'captchaId': captchaId,
        },
      );
      final payload = _extractDataMap(response.data, '登录失败');
      return AuthResponse.fromJson(payload);
    } on DioException catch (e) {
      throw Exception(_extractDioErrorMessage(e, '网络请求异常'));
    }
  }

  /// 发送邮箱验证码
  Future<EmailCodeResponse> sendEmailCode({
    required String email,
    String purpose = 'register',
  }) async {
    try {
      final response = await _client.dio.post(
        ApiConstants.authEmailSend,
        data: {
          'email': email.trim(),
          'purpose': purpose,
        },
      );
      final payload = _extractDataMap(response.data, '发送验证码失败');
      return EmailCodeResponse.fromJson(payload);
    } on DioException catch (e) {
      throw Exception(_extractDioErrorMessage(e, '网络请求异常'));
    }
  }

  /// 提交用户注册并获取登录会话
  Future<AuthResponse> register({
    required String username,
    required String password,
    required String email,
    required String emailCode,
  }) async {
    try {
      final response = await _client.dio.post(
        ApiConstants.authRegister,
        data: {
          'username': username.trim(),
          'password': password,
          'email': email.trim(),
          'emailCode': emailCode.trim(),
        },
      );
      final payload = _extractDataMap(response.data, '注册失败');
      return AuthResponse.fromJson(payload);
    } on DioException catch (e) {
      throw Exception(_extractDioErrorMessage(e, '网络请求异常'));
    }
  }

  Future<UserModel> getUserProfile() async {
    final response = await _client.dio.get(ApiConstants.userAccount);
    final data = response.data;
    if (data is Map<String, dynamic> && data['code'] == 0 && data['data'] != null) {
      final payload = data['data'] as Map<String, dynamic>;
      final userMap = payload['user'] is Map<String, dynamic>
          ? payload['user'] as Map<String, dynamic>
          : payload;
      return UserModel.fromJson(userMap);
    }
    throw Exception(data['message'] ?? '获取用户信息失败');
  }
}
