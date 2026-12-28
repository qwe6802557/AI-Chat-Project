import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../../code_control/providers/code_control_provider.dart';
import 'model_switcher_bottom_sheet.dart';

/// Stitch AI 顶部导航状态栏
class ChatTopHeader extends ConsumerWidget {
  final String selectedModel;
  final VoidCallback onModelTap;
  final VoidCallback onProfileTap;
  final VoidCallback? onCodeControlTap;

  const ChatTopHeader({
    super.key,
    required this.selectedModel,
    required this.onModelTap,
    required this.onProfileTap,
    this.onCodeControlTap,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final authState = ref.watch(authProvider);
    final codeState = ref.watch(codeControlProvider);
    final username = authState.user?.username ?? 'AI User';
    final pendingCount = codeState.pendingApprovalCount;
    final runningCount = codeState.runningSessionCount;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 8.0),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Flexible(
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 34.0,
                    height: 34.0,
                    decoration: BoxDecoration(
                      color: const Color(0xFF0F172A),
                      borderRadius: BorderRadius.circular(
                        StitchTokens.radiusMd,
                      ),
                      border: Border.all(
                        color: StitchTokens.primaryGlow.withValues(alpha: 0.25),
                        width: 1.0,
                      ),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: Image.asset(
                      'assets/images/logo.png',
                      fit: BoxFit.contain,
                    ),
                  ),
                  const SizedBox(width: 9.0),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Text(
                            'ERJ CHAT',
                            style: TextStyle(
                              fontSize: 15.5,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.6,
                              color: StitchTokens.onSurface,
                            ),
                          ),
                          const SizedBox(width: 5.0),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 5.0,
                              vertical: 1.5,
                            ),
                            decoration: BoxDecoration(
                              color: StitchTokens.primary.withValues(
                                alpha: 0.12,
                              ),
                              borderRadius: BorderRadius.circular(
                                StitchTokens.radiusFull,
                              ),
                              border: Border.all(
                                color: StitchTokens.primary.withValues(
                                  alpha: 0.3,
                                ),
                                width: 0.8,
                              ),
                            ),
                            child: const Text(
                              'AI',
                              style: TextStyle(
                                fontSize: 9.5,
                                fontWeight: FontWeight.w700,
                                color: StitchTokens.primary,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const Text(
                        '智能 AI 对话助手',
                        style: TextStyle(
                          fontSize: 11.0,
                          color: StitchTokens.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 6.0),
          Flexible(
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (pendingCount > 0 || runningCount > 0) ...[
                  GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: onCodeControlTap,
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(
                        minWidth: 44.0,
                        minHeight: 44.0,
                      ),
                      child: Center(
                        widthFactor: 1.0,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8.0,
                            vertical: 4.0,
                          ),
                          decoration: BoxDecoration(
                            color: pendingCount > 0
                                ? const Color(0xFFFFFBEB)
                                : const Color(0xFFEFF6FF),
                            borderRadius: BorderRadius.circular(
                              StitchTokens.radiusFull,
                            ),
                            border: Border.all(
                              color: pendingCount > 0
                                  ? const Color(0xFFFCD34D)
                                  : const Color(0xFFBFDBFE),
                              width: 0.8,
                            ),
                          ),
                          child: Text(
                            pendingCount > 0
                                ? '待批 $pendingCount'
                                : '编码 $runningCount',
                            style: TextStyle(
                              fontFamily: 'monospace',
                              fontSize: 10.5,
                              fontWeight: FontWeight.w700,
                              color: pendingCount > 0
                                  ? const Color(0xFFB45309)
                                  : StitchTokens.primary,
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 5.0),
                ],
                Flexible(
                  child: GestureDetector(
                    onTap: onModelTap,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8.0,
                        vertical: 4.0,
                      ),
                      decoration: BoxDecoration(
                        color: StitchTokens.surfaceContainerLow,
                        borderRadius: BorderRadius.circular(
                          StitchTokens.radiusFull,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 6.0,
                            height: 6.0,
                            decoration: const BoxDecoration(
                              color: StitchTokens.playbackEmerald,
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 5.0),
                          Flexible(
                            child: Text(
                              ModelSwitcherBottomSheet.formatModelLabel(
                                selectedModel,
                              ),
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 11.0,
                                fontWeight: FontWeight.w600,
                                color: StitchTokens.onSurfaceVariant,
                              ),
                            ),
                          ),
                          const SizedBox(width: 3.0),
                          const Icon(
                            Icons.keyboard_arrow_down_rounded,
                            size: 14.0,
                            color: StitchTokens.onSurfaceVariant,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 6.0),
                GestureDetector(
                onTap: onProfileTap,
                child: Stack(
                  children: [
                    CircleAvatar(
                      radius: 16.0,
                      backgroundColor: StitchTokens.primaryContainer.withValues(alpha: 0.2),
                      child: Text(
                        username.isNotEmpty ? username[0].toUpperCase() : 'U',
                        style: const TextStyle(
                          fontSize: 14.0,
                          fontWeight: FontWeight.w700,
                          color: StitchTokens.primary,
                        ),
                      ),
                    ),
                    Positioned(
                      right: 0,
                      bottom: 0,
                      child: Container(
                        width: 8.0,
                        height: 8.0,
                        decoration: BoxDecoration(
                          color: StitchTokens.playbackEmerald,
                          shape: BoxShape.circle,
                          border: Border.all(color: Colors.white, width: 1.5),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          ),
        ],
      ),
    );
  }
}
