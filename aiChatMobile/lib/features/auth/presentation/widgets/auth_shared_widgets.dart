import 'package:flutter/material.dart';
import '../../../../core/theme/stitch_tokens.dart';

/// 认证页统一品牌头部（复用 Logo 光晕容器与标题排版）
class AuthBrandHeader extends StatelessWidget {
  final String subtitle;

  const AuthBrandHeader({
    super.key,
    required this.subtitle,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Center(
          child: Container(
            width: 72.0,
            height: 72.0,
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A),
              borderRadius: BorderRadius.circular(StitchTokens.radiusXl),
              boxShadow: [
                BoxShadow(
                  color: StitchTokens.primaryGlow.withValues(alpha: 0.35),
                  blurRadius: 24.0,
                  spreadRadius: 2.0,
                ),
              ],
              border: Border.all(
                color: StitchTokens.primaryGlow.withValues(alpha: 0.3),
                width: 1.2,
              ),
            ),
            clipBehavior: Clip.antiAlias,
            child: Image.asset(
              'assets/images/logo.png',
              fit: BoxFit.contain,
            ),
          ),
        ),
        const SizedBox(height: 18.0),
        const Center(
          child: Text(
            'ERJ CHAT',
            style: TextStyle(
              fontSize: 28.0,
              fontWeight: FontWeight.w800,
              letterSpacing: 1.5,
              color: StitchTokens.onSurface,
            ),
          ),
        ),
        const SizedBox(height: 6.0),
        Center(
          child: Text(
            subtitle,
            style: const TextStyle(
              fontSize: 13.0,
              color: StitchTokens.onSurfaceVariant,
              letterSpacing: 0.5,
            ),
          ),
        ),
      ],
    );
  }
}

/// 认证输入框统一 Stitch 样式装饰器
InputDecoration buildAuthInputDecoration({
  required String labelText,
  required IconData prefixIcon,
  String? hintText,
  String? helperText,
  Widget? suffixIcon,
}) {
  const radius = BorderRadius.all(Radius.circular(StitchTokens.radiusLg));

  return InputDecoration(
    labelText: labelText,
    hintText: hintText,
    helperText: helperText,
    helperMaxLines: 2,
    errorMaxLines: 2,
    labelStyle: const TextStyle(
      fontSize: 14.0,
      color: StitchTokens.onSurfaceVariant,
    ),
    helperStyle: const TextStyle(
      fontSize: 12.0,
      color: StitchTokens.outline,
    ),
    errorStyle: const TextStyle(
      fontSize: 12.0,
      color: StitchTokens.crimsonStop,
    ),
    contentPadding: const EdgeInsets.symmetric(
      horizontal: 14.0,
      vertical: 16.0,
    ),
    prefixIcon: Icon(
      prefixIcon,
      size: 20.0,
      color: StitchTokens.onSurfaceVariant,
    ),
    suffixIcon: suffixIcon,
    border: const OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: StitchTokens.outlineVariant),
    ),
    enabledBorder: const OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: StitchTokens.outlineVariant),
    ),
    focusedBorder: const OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: StitchTokens.primary, width: 1.5),
    ),
    errorBorder: const OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: StitchTokens.crimsonStop),
    ),
    focusedErrorBorder: const OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: StitchTokens.crimsonStop, width: 1.5),
    ),
  );
}

/// 密码显隐切换按钮（保证 >= 48px 触控热区）
class AuthPasswordVisibilityButton extends StatelessWidget {
  final bool obscureText;
  final VoidCallback onToggle;

  const AuthPasswordVisibilityButton({
    super.key,
    required this.obscureText,
    required this.onToggle,
  });

  @override
  Widget build(BuildContext context) {
    return IconButton(
      onPressed: onToggle,
      tooltip: obscureText ? '显示密码' : '隐藏密码',
      constraints: const BoxConstraints(minWidth: 48.0, minHeight: 48.0),
      icon: Icon(
        obscureText ? Icons.visibility_outlined : Icons.visibility_off_outlined,
        size: 20.0,
        color: StitchTokens.onSurfaceVariant,
      ),
    );
  }
}

/// 认证页底部引导跳转栏（登录 / 注册互跳）
class AuthPageFooterSwitch extends StatelessWidget {
  final String prompt;
  final String actionLabel;
  final VoidCallback? onAction;

  const AuthPageFooterSwitch({
    super.key,
    required this.prompt,
    required this.actionLabel,
    this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Text(
          prompt,
          style: const TextStyle(
            fontSize: 13.0,
            color: StitchTokens.onSurfaceVariant,
          ),
        ),
        TextButton(
          onPressed: onAction,
          style: TextButton.styleFrom(
            minimumSize: const Size(44.0, 44.0),
            padding: const EdgeInsets.symmetric(horizontal: 8.0),
            foregroundColor: StitchTokens.primary,
          ),
          child: Text(
            actionLabel,
            style: const TextStyle(
              fontSize: 13.0,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ],
    );
  }
}
