/// 认证表单校验规则（与服务端 LoginDto / RegisterDto 保持一致）
class AuthValidators {
  AuthValidators._();

  static final RegExp _usernamePattern = RegExp(r'^[a-zA-Z0-9_]{3,20}$');
  static final RegExp _passwordPattern =
      RegExp(r'^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d@$!%*#?&]{6,20}$');
  static final RegExp _emailPattern = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
  static final RegExp _emailCodePattern = RegExp(r'^\d{6}$');

  /// 判断邮箱格式是否有效（用于控制发送验证码按钮可用态）
  static bool isValidEmail(String value) {
    return _emailPattern.hasMatch(value.trim());
  }

  /// 校验登录账号（用户名或邮箱）
  static String? validateLoginAccount(String? value) {
    final trimmed = value?.trim() ?? '';
    if (trimmed.isEmpty) return '请输入用户名或邮箱';
    if (trimmed.length < 3) return '账号不能少于3位';
    if (trimmed.length > 100) return '账号不能超过100位';
    return null;
  }

  /// 校验登录密码
  static String? validateLoginPassword(String? value) {
    final raw = value ?? '';
    if (raw.isEmpty) return '请输入密码';
    if (raw.length < 6) return '密码不能少于6位';
    return null;
  }

  /// 校验图形验证码
  static String? validateCaptcha(String? value) {
    final trimmed = value?.trim() ?? '';
    if (trimmed.isEmpty) return '请输入图形验证码';
    if (trimmed.length < 4) return '验证码不能少于4位';
    if (trimmed.length > 6) return '验证码不能超过6位';
    return null;
  }

  /// 校验注册用户名（3-20位字母、数字、下划线）
  static String? validateRegisterUsername(String? value) {
    final trimmed = value?.trim() ?? '';
    if (trimmed.isEmpty) return '请输入用户名';
    if (trimmed.length < 3) return '用户名至少3个字符';
    if (trimmed.length > 20) return '用户名最多20个字符';
    if (!_usernamePattern.hasMatch(trimmed)) {
      return '用户名只能包含字母、数字、下划线';
    }
    return null;
  }

  /// 校验注册密码（6-20位，必须包含字母和数字）
  static String? validateRegisterPassword(String? value) {
    final raw = value ?? '';
    if (raw.isEmpty) return '请输入密码';
    if (raw.length < 6) return '密码至少6个字符';
    if (raw.length > 20) return '密码最多20个字符';
    if (!_passwordPattern.hasMatch(raw)) {
      return '密码须同时包含字母和数字，可含 @\$!%*#?&';
    }
    return null;
  }

  /// 校验注册邮箱
  static String? validateEmail(String? value) {
    final trimmed = value?.trim() ?? '';
    if (trimmed.isEmpty) return '请输入邮箱地址';
    if (!isValidEmail(trimmed)) return '邮箱格式不正确';
    return null;
  }

  /// 校验6位数字邮箱验证码
  static String? validateEmailCode(String? value) {
    final trimmed = value?.trim() ?? '';
    if (trimmed.isEmpty) return '请输入邮箱验证码';
    if (!_emailCodePattern.hasMatch(trimmed)) return '验证码必须是6位数字';
    return null;
  }
}
