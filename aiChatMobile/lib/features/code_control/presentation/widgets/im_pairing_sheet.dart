import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../providers/code_control_provider.dart';

/// IM 渠道 6 位动态配对码绑定与已授权目标管理抽屉
class ImPairingSheet extends ConsumerWidget {
  const ImPairingSheet({super.key});

  Future<void> _copyText(
    BuildContext context,
    String text,
    String message,
  ) async {
    await Clipboard.setData(ClipboardData(text: text));
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(message),
          duration: const Duration(seconds: 2),
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(codeControlProvider);
    final notifier = ref.read(codeControlProvider.notifier);
    final pair = state.activePairCode;

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16.0, 14.0, 16.0, 20.0),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const Expanded(
                    child: Text(
                      'IM 离位审批授权配对',
                      style: TextStyle(
                        fontSize: 16.5,
                        fontWeight: FontWeight.w700,
                        color: StitchTokens.onSurface,
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: const Icon(Icons.close_rounded, size: 20.0),
                  ),
                ],
              ),
              const Text(
                '为防止多人共享群越权批准命令，请生成 5 分钟有效的 6 位配对码，并在自己的企微/飞书/钉钉/QQ/微信机器人私聊或受控群中发送绑定指令。',
                style: TextStyle(
                  fontSize: 12.5,
                  color: StitchTokens.onSurfaceVariant,
                  height: 1.45,
                ),
              ),
              const SizedBox(height: 14.0),
              if (pair != null) ...[
                Container(
                  padding: const EdgeInsets.all(14.0),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEFF6FF),
                    borderRadius: BorderRadius.circular(StitchTokens.radiusXl),
                    border: Border.all(color: const Color(0xFFBFDBFE)),
                  ),
                  child: Column(
                    children: [
                      Text(
                        pair.pairCode,
                        style: const TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 28.0,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 6.0,
                          color: StitchTokens.primary,
                          fontFeatures: [FontFeature.tabularFigures()],
                        ),
                      ),
                      const SizedBox(height: 6.0),
                      Text(
                        '5 分钟内有效 · 向机器人发送：${pair.bindCommand}',
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 11.5,
                          color: Color(0xFF1E40AF),
                        ),
                      ),
                      const SizedBox(height: 10.0),
                      FilledButton.icon(
                        onPressed: () => _copyText(
                          context,
                          pair.bindCommand,
                          '已复制绑定指令：${pair.bindCommand}',
                        ),
                        style: FilledButton.styleFrom(
                          backgroundColor: StitchTokens.primary,
                          minimumSize: const Size.fromHeight(44.0),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(
                              StitchTokens.radiusLg,
                            ),
                          ),
                        ),
                        icon: const Icon(Icons.copy_rounded, size: 16.0),
                        label: const Text('一键复制绑定指令'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 10.0),
              ],
              OutlinedButton.icon(
                onPressed: state.generatingPairCode
                    ? null
                    : () async {
                        final err = await notifier.generateImPairCode();
                        if (err != null && context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('生成失败：$err')),
                          );
                        }
                      },
                style: OutlinedButton.styleFrom(
                  foregroundColor: StitchTokens.primary,
                  side: BorderSide(
                    color: StitchTokens.primary.withValues(alpha: 0.45),
                  ),
                  minimumSize: const Size.fromHeight(44.0),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                  ),
                ),
                icon: const Icon(Icons.key_rounded, size: 16.0),
                label: Text(
                  state.generatingPairCode
                      ? '正在签发...'
                      : (pair == null ? '生成 6 位配对码' : '重新生成配对码'),
                ),
              ),
              const SizedBox(height: 18.0),
              const Text(
                '已授权接收目标',
                style: TextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w700,
                  color: StitchTokens.onSurface,
                ),
              ),
              const SizedBox(height: 8.0),
              if (state.imTargets.isEmpty)
                Container(
                  padding: const EdgeInsets.all(14.0),
                  decoration: BoxDecoration(
                    color: StitchTokens.surfaceContainerLow,
                    borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                  ),
                  child: const Text(
                    '暂无已绑定 IM 会话。完成配对后，待审批提醒将自动推送至对应会话，且支持回复 /ok、/no、/steer、/stop。',
                    style: TextStyle(
                      fontSize: 12.0,
                      color: StitchTokens.onSurfaceVariant,
                      height: 1.45,
                    ),
                  ),
                )
              else
                ...state.imTargets.map((target) {
                  final maskedId = target.targetFromId.length > 14
                      ? '${target.targetFromId.substring(0, 6)}...${target.targetFromId.substring(target.targetFromId.length - 4)}'
                      : target.targetFromId;
                  return Container(
                    margin: const EdgeInsets.only(bottom: 8.0),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12.0,
                      vertical: 8.0,
                    ),
                    decoration: BoxDecoration(
                      color: StitchTokens.surfaceContainerLowest,
                      borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                target.label ?? target.channelType,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 13.0,
                                  fontWeight: FontWeight.w600,
                                  color: StitchTokens.onSurface,
                                ),
                              ),
                              Text(
                                '${target.channelType} · $maskedId',
                                style: const TextStyle(
                                  fontFamily: 'monospace',
                                  fontSize: 11.0,
                                  color: StitchTokens.onSurfaceVariant,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Switch.adaptive(
                          value: target.isEnabled,
                          activeTrackColor: StitchTokens.primary,
                          onChanged: (val) =>
                              notifier.toggleImTarget(target.id, val),
                        ),
                        IconButton(
                          tooltip: '解除绑定',
                          onPressed: () => notifier.deleteImTarget(target.id),
                          icon: const Icon(
                            Icons.delete_outline_rounded,
                            color: StitchTokens.crimsonStop,
                            size: 20.0,
                          ),
                        ),
                      ],
                    ),
                  );
                }),
            ],
          ),
        ),
      ),
    );
  }
}
