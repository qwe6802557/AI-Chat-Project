import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/stitch_tokens.dart';
import '../../../shared/widgets/glass_card.dart';
import '../../../shared/widgets/cyber_button.dart';
import '../../../shared/widgets/site_icp_footer.dart';
import '../domain/auth_validators.dart';
import '../providers/auth_provider.dart';
import 'widgets/auth_shared_widgets.dart';

/// Stitch 科技毛玻璃登录页面
class LoginPage extends ConsumerStatefulWidget {
  const LoginPage({super.key});

  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final _formKey = GlobalKey<FormState>();
  final _usernameController = TextEditingController();
  final _passwordController = TextEditingController();
  final _captchaController = TextEditingController();

  String? _captchaId;
  String? _captchaSvg;
  Uint8List? _captchaBitmapBytes;
  bool _isLoadingCaptcha = false;
  bool _obscurePassword = true;
  bool _rememberAccount = true;
  bool _hasSubmitted = false;

  @override
  void initState() {
    super.initState();
    _loadSavedAccount();
    _refreshCaptcha();
  }

  Future<void> _loadSavedAccount() async {
    try {
      final storage = ref.read(secureStorageProvider);
      final saved = await storage.getSavedAccount();
      if (saved != null && mounted) {
        setState(() {
          if (_usernameController.text.isEmpty) {
            _usernameController.text = saved['username'] ?? '';
          }
          if (_passwordController.text.isEmpty) {
            _passwordController.text = saved['password'] ?? '';
          }
          _rememberAccount = true;
        });
      }
    } catch (_) {}
  }

  @override
  void dispose() {
    _usernameController.dispose();
    _passwordController.dispose();
    _captchaController.dispose();
    super.dispose();
  }

  Future<void> _refreshCaptcha() async {
    setState(() => _isLoadingCaptcha = true);
    try {
      final repo = ref.read(authRepositoryProvider);
      final res = await repo.getCaptcha();
      final raw = res.captchaImage;

      String? svgContent;
      Uint8List? bitmapBytes;

      if (raw.contains('image/svg+xml') || raw.trim().startsWith('<svg')) {
        if (raw.contains('base64,')) {
          final base64Str = raw.split('base64,')[1];
          svgContent = utf8.decode(base64Decode(base64Str));
        } else if (raw.contains(',')) {
          final uriStr = raw.split(',')[1];
          svgContent = Uri.decodeComponent(uriStr);
        } else {
          svgContent = raw;
        }
      } else {
        final base64Raw = raw.contains(',') ? raw.split(',')[1] : raw;
        try {
          bitmapBytes = base64Decode(base64Raw);
        } catch (_) {}
      }

      if (mounted) {
        setState(() {
          _captchaId = res.captchaId;
          _captchaSvg = svgContent;
          _captchaBitmapBytes = bitmapBytes;
          _isLoadingCaptcha = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() => _isLoadingCaptcha = false);
      }
    }
  }

  Future<void> _handleLogin() async {
    if (!_hasSubmitted) {
      setState(() => _hasSubmitted = true);
    }
    if (!(_formKey.currentState?.validate() ?? false)) {
      return;
    }

    if (_captchaId == null) {
      _refreshCaptcha();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('验证码正在刷新，请稍候重试')),
      );
      return;
    }

    final username = _usernameController.text.trim();
    final password = _passwordController.text;
    final captcha = _captchaController.text.trim();

    try {
      await ref.read(authProvider.notifier).login(
            username: username,
            password: password,
            captcha: captcha,
            captchaId: _captchaId!,
            rememberAccount: _rememberAccount,
          );
    } catch (e) {
      _captchaController.clear();
      _refreshCaptcha();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(e.toString().replaceAll('Exception: ', '')),
            backgroundColor: StitchTokens.crimsonStop,
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authProvider);
    final isLoading = authState.status == AuthStatus.loading;

    return Scaffold(
      backgroundColor: StitchTokens.background,
      body: SafeArea(
        child: SingleChildScrollView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: const EdgeInsets.symmetric(horizontal: 24.0, vertical: 28.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 24.0),
              const AuthBrandHeader(subtitle: 'AI 智能创作平台'),
              const SizedBox(height: 28.0),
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
                        key: const ValueKey('login_username_field'),
                        controller: _usernameController,
                        enabled: !isLoading,
                        textInputAction: TextInputAction.next,
                        validator: AuthValidators.validateLoginAccount,
                        decoration: buildAuthInputDecoration(
                          labelText: '账号 / 邮箱',
                          prefixIcon: Icons.person_outline_rounded,
                        ),
                      ),
                      const SizedBox(height: 16.0),
                      TextFormField(
                        key: const ValueKey('login_password_field'),
                        controller: _passwordController,
                        enabled: !isLoading,
                        obscureText: _obscurePassword,
                        textInputAction: TextInputAction.next,
                        validator: AuthValidators.validateLoginPassword,
                        decoration: buildAuthInputDecoration(
                          labelText: '密码',
                          prefixIcon: Icons.lock_outline_rounded,
                          suffixIcon: AuthPasswordVisibilityButton(
                            key: const ValueKey('login_password_visibility_btn'),
                            obscureText: _obscurePassword,
                            onToggle: () {
                              setState(() => _obscurePassword = !_obscurePassword);
                            },
                          ),
                        ),
                      ),
                      const SizedBox(height: 16.0),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: TextFormField(
                              key: const ValueKey('login_captcha_field'),
                              controller: _captchaController,
                              enabled: !isLoading,
                              maxLength: 6,
                              textInputAction: TextInputAction.done,
                              onFieldSubmitted: (_) {
                                if (!isLoading) _handleLogin();
                              },
                              validator: AuthValidators.validateCaptcha,
                              decoration: buildAuthInputDecoration(
                                labelText: '图形验证码',
                                prefixIcon: Icons.verified_user_outlined,
                              ).copyWith(counterText: ''),
                            ),
                          ),
                          const SizedBox(width: 12.0),
                          Semantics(
                            button: true,
                            label: '刷新图形验证码',
                            child: GestureDetector(
                              key: const ValueKey('login_captcha_refresh'),
                              onTap: _isLoadingCaptcha ? null : _refreshCaptcha,
                              child: Container(
                                width: 112.0,
                                height: 54.0,
                                decoration: BoxDecoration(
                                  color: StitchTokens.surfaceContainerLow,
                                  borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                                  border: Border.all(color: StitchTokens.outlineVariant),
                                ),
                                child: _isLoadingCaptcha
                                    ? const Center(
                                        child: SizedBox(
                                          width: 20.0,
                                          height: 20.0,
                                          child: CircularProgressIndicator(strokeWidth: 2.0),
                                        ),
                                      )
                                    : (_captchaSvg != null
                                        ? ClipRRect(
                                            borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                                            child: SvgPicture.string(
                                              _captchaSvg!,
                                              fit: BoxFit.fill,
                                              width: 112.0,
                                              height: 54.0,
                                            ),
                                          )
                                        : (_captchaBitmapBytes != null
                                            ? ClipRRect(
                                                borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                                                child: Image.memory(
                                                  _captchaBitmapBytes!,
                                                  fit: BoxFit.fill,
                                                ),
                                              )
                                            : const Center(
                                                child: Text(
                                                  '点击刷新',
                                                  style: TextStyle(
                                                    fontSize: 12.0,
                                                    color: StitchTokens.outline,
                                                  ),
                                                ),
                                              ))),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8.0),
                      InkWell(
                        key: const ValueKey('login_remember_toggle'),
                        borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
                        onTap: isLoading
                            ? null
                            : () {
                                setState(() => _rememberAccount = !_rememberAccount);
                              },
                        child: SizedBox(
                          height: 44.0,
                          child: Row(
                            children: [
                              SizedBox(
                                width: 24.0,
                                height: 24.0,
                                child: Checkbox(
                                  value: _rememberAccount,
                                  activeColor: StitchTokens.primary,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(4.0),
                                  ),
                                  onChanged: isLoading
                                      ? null
                                      : (val) {
                                          setState(() => _rememberAccount = val ?? false);
                                        },
                                ),
                              ),
                              const SizedBox(width: 8.0),
                              const Text(
                                '记住账号密码',
                                style: TextStyle(
                                  fontSize: 13.0,
                                  color: StitchTokens.onSurfaceVariant,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 16.0),
                      CyberButton(
                        key: const ValueKey('login_submit_btn'),
                        height: 48.0,
                        onPressed: isLoading ? null : _handleLogin,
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
                                '立即登录',
                                style: TextStyle(
                                  color: Colors.white,
                                  fontSize: 16.0,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                      ),
                      const SizedBox(height: 12.0),
                      AuthPageFooterSwitch(
                        key: const ValueKey('login_to_register_switch'),
                        prompt: '还没有账号？',
                        actionLabel: '注册账号',
                        onAction: isLoading ? null : () => context.push('/register'),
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
