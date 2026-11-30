import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/stitch_tokens.dart';
import '../../../shared/widgets/cyber_button.dart';
import '../../../shared/widgets/glass_card.dart';
import '../../../shared/widgets/site_icp_footer.dart';
import '../domain/auth_validators.dart';
import '../providers/auth_provider.dart';
import 'widgets/auth_shared_widgets.dart';

/// Stitch 科技毛玻璃注册页面
class RegisterPage extends ConsumerStatefulWidget {
  const RegisterPage({super.key});

  @override
  ConsumerState<RegisterPage> createState() => _RegisterPageState();
}

class _RegisterPageState extends ConsumerState<RegisterPage> {
  final _formKey = GlobalKey<FormState>();
  final _usernameController = TextEditingController();
  final _passwordController = TextEditingController();
  final _emailController = TextEditingController();
  final _emailCodeController = TextEditingController();

  bool _obscurePassword = true;
  bool _canSendCode = false;
  bool _isSendingCode = false;
  bool _hasSubmitted = false;
  int _countdown = 0;
  Timer? _countdownTimer;

  @override
  void dispose() {
    _countdownTimer?.cancel();
    _usernameController.dispose();
    _passwordController.dispose();
    _emailController.dispose();
    _emailCodeController.dispose();
    super.dispose();
  }

  void _navigateBackToLogin() {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go('/login');
    }
  }

  void _handleEmailChanged(String value) {
    final valid = AuthValidators.isValidEmail(value);
    if (valid != _canSendCode) {
      setState(() => _canSendCode = valid);
    }
  }

  void _startCountdown() {
    _countdownTimer?.cancel();
    setState(() => _countdown = 60);
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_countdown <= 1) {
        timer.cancel();
        setState(() => _countdown = 0);
      } else {
        setState(() => _countdown -= 1);
      }
    });
  }

  Future<void> _handleSendEmailCode() async {
    if (!_canSendCode || _countdown > 0 || _isSendingCode) return;

    final email = _emailController.text.trim();
    if (!AuthValidators.isValidEmail(email)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('请先输入有效的邮箱地址'),
          backgroundColor: StitchTokens.crimsonStop,
        ),
      );
      return;
    }

    setState(() => _isSendingCode = true);
    try {
      final res = await ref.read(authRepositoryProvider).sendEmailCode(
            email: email,
            purpose: 'register',
          );
      if (!mounted) return;

      _startCountdown();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            kDebugMode && res.code != null
                ? '${res.message}（开发验证码: ${res.code}）'
                : res.message,
          ),
          backgroundColor: StitchTokens.playbackEmerald,
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(e.toString().replaceAll('Exception: ', '')),
          backgroundColor: StitchTokens.crimsonStop,
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _isSendingCode = false);
      }
    }
  }

  Future<void> _handleRegister() async {
    if (!_hasSubmitted) {
      setState(() => _hasSubmitted = true);
    }
    if (!(_formKey.currentState?.validate() ?? false)) {
      return;
    }

    try {
      await ref.read(authProvider.notifier).register(
            username: _usernameController.text.trim(),
            password: _passwordController.text,
            email: _emailController.text.trim(),
            emailCode: _emailCodeController.text.trim(),
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('注册成功，已自动登录'),
          backgroundColor: StitchTokens.playbackEmerald,
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(e.toString().replaceAll('Exception: ', '')),
          backgroundColor: StitchTokens.crimsonStop,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authProvider);
    final isLoading = authState.status == AuthStatus.loading;
    final canTriggerSend =
        _canSendCode && _countdown == 0 && !_isSendingCode && !isLoading;

    return Scaffold(
      backgroundColor: StitchTokens.background,
      body: SafeArea(
        child: SingleChildScrollView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: const EdgeInsets.fromLTRB(24.0, 12.0, 24.0, 28.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  key: const ValueKey('register_back_btn'),
                  onPressed: isLoading ? null : _navigateBackToLogin,
                  style: TextButton.styleFrom(
                    minimumSize: const Size(44.0, 44.0),
                    padding: const EdgeInsets.symmetric(horizontal: 8.0),
                    foregroundColor: StitchTokens.onSurfaceVariant,
                  ),
                  icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 16.0),
                  label: const Text(
                    '返回登录',
                    style: TextStyle(fontSize: 14.0, fontWeight: FontWeight.w500),
                  ),
                ),
              ),
              const SizedBox(height: 8.0),
              const AuthBrandHeader(subtitle: '创建您的专属 AI 创作账号'),
              const SizedBox(height: 24.0),
              GlassCard(
                padding: const EdgeInsets.all(24.0),
                child: Form(
                  key: _formKey,
                  autovalidateMode: _hasSubmitted
                      ? AutovalidateMode.onUserInteraction
                      : AutovalidateMode.disabled,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      TextFormField(
                        key: const ValueKey('register_username_field'),
                        controller: _usernameController,
                        enabled: !isLoading,
                        textInputAction: TextInputAction.next,
                        validator: AuthValidators.validateRegisterUsername,
                        decoration: buildAuthInputDecoration(
                          labelText: '用户名',
                          prefixIcon: Icons.person_outline_rounded,
                          helperText: '3-20位字母、数字或下划线',
                        ),
                      ),
                      const SizedBox(height: 16.0),
                      TextFormField(
                        key: const ValueKey('register_password_field'),
                        controller: _passwordController,
                        enabled: !isLoading,
                        obscureText: _obscurePassword,
                        textInputAction: TextInputAction.next,
                        validator: AuthValidators.validateRegisterPassword,
                        decoration: buildAuthInputDecoration(
                          labelText: '密码',
                          prefixIcon: Icons.lock_outline_rounded,
                          helperText: '6-20位，须包含字母和数字',
                          suffixIcon: AuthPasswordVisibilityButton(
                            key: const ValueKey('register_password_visibility_btn'),
                            obscureText: _obscurePassword,
                            onToggle: () {
                              setState(() => _obscurePassword = !_obscurePassword);
                            },
                          ),
                        ),
                      ),
                      const SizedBox(height: 16.0),
                      TextFormField(
                        key: const ValueKey('register_email_field'),
                        controller: _emailController,
                        enabled: !isLoading,
                        keyboardType: TextInputType.emailAddress,
                        textInputAction: TextInputAction.next,
                        onChanged: _handleEmailChanged,
                        validator: AuthValidators.validateEmail,
                        decoration: buildAuthInputDecoration(
                          labelText: '邮箱地址',
                          prefixIcon: Icons.mail_outline_rounded,
                        ),
                      ),
                      const SizedBox(height: 16.0),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: TextFormField(
                              key: const ValueKey('register_email_code_field'),
                              controller: _emailCodeController,
                              enabled: !isLoading,
                              keyboardType: TextInputType.number,
                              textInputAction: TextInputAction.done,
                              inputFormatters: [
                                FilteringTextInputFormatter.digitsOnly,
                                LengthLimitingTextInputFormatter(6),
                              ],
                              onFieldSubmitted: (_) {
                                if (!isLoading) _handleRegister();
                              },
                              validator: AuthValidators.validateEmailCode,
                              decoration: buildAuthInputDecoration(
                                labelText: '邮箱验证码',
                                prefixIcon: Icons.verified_user_outlined,
                              ),
                            ),
                          ),
                          const SizedBox(width: 12.0),
                          SizedBox(
                            width: 112.0,
                            height: 54.0,
                            child: OutlinedButton(
                              key: const ValueKey('register_send_code_btn'),
                              onPressed: canTriggerSend ? _handleSendEmailCode : null,
                              style: OutlinedButton.styleFrom(
                                padding: const EdgeInsets.symmetric(horizontal: 10.0),
                                backgroundColor: canTriggerSend
                                    ? StitchTokens.primary.withValues(alpha: 0.06)
                                    : StitchTokens.surfaceContainerLow,
                                foregroundColor: StitchTokens.primary,
                                disabledForegroundColor: StitchTokens.outline,
                                side: BorderSide(
                                  color: canTriggerSend
                                      ? StitchTokens.primary.withValues(alpha: 0.45)
                                      : StitchTokens.outlineVariant,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                                ),
                              ),
                              child: _isSendingCode
                                  ? const SizedBox(
                                      width: 18.0,
                                      height: 18.0,
                                      child: CircularProgressIndicator(strokeWidth: 2.0),
                                    )
                                  : Text(
                                      _countdown > 0 ? '${_countdown}s' : '发送验证码',
                                      style: const TextStyle(
                                        fontSize: 13.0,
                                        fontWeight: FontWeight.w600,
                                        fontFeatures: [FontFeature.tabularFigures()],
                                      ),
                                    ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 24.0),
                      CyberButton(
                        key: const ValueKey('register_submit_btn'),
                        height: 48.0,
                        onPressed: isLoading ? null : _handleRegister,
                        child: isLoading
                            ? const SizedBox(
                                width: 20.0,
                                height: 20.0,
                                child: CircularProgressIndicator(
                                  color: Colors.white,
                                  strokeWidth: 2.0,
                                ),
                              )
                            : const Text(
                                '立即注册',
                                style: TextStyle(
                                  color: Colors.white,
                                  fontSize: 16.0,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                      ),
                      const SizedBox(height: 12.0),
                      AuthPageFooterSwitch(
                        key: const ValueKey('register_to_login_switch'),
                        prompt: '已经有账号？',
                        actionLabel: '立即登录',
                        onAction: isLoading ? null : _navigateBackToLogin,
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 20.0),
              const SiteIcpFooter(),
            ],
          ),
        ),
      ),
    );
  }
}
