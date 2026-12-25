import 'package:flutter/material.dart';
import '../../../../core/constants/api_constants.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../../../shared/widgets/glass_card.dart';
import '../../domain/voice_task_model.dart';
import '../../providers/voice_provider.dart';
import 'voice_params_sheet.dart';
import 'voice_stt_composer.dart';
import 'voice_tts_composer.dart';

/// 语音工作台底部常驻悬浮控制台门面
class VoiceControlBar extends StatelessWidget {
  final VoiceState state;
  final VoiceNotifier notifier;

  const VoiceControlBar({
    super.key,
    required this.state,
    required this.notifier,
  });

  void _openParamsSheet(BuildContext context) {
    VoiceParamsSheet.show(
      context,
      state: state,
      onVoiceChange: notifier.setTtsVoiceId,
      onSpeedChange: notifier.setTtsSpeed,
      onLanguageChange: notifier.setTtsLanguage,
      onModelChange: notifier.setTtsModel,
    );
  }

  @override
  Widget build(BuildContext context) {
    final isTts = state.currentMode == VoiceTaskType.tts;

    return Container(
      padding: const EdgeInsets.fromLTRB(14.0, 4.0, 14.0, 84.0),
      child: GlassCard(
        padding: const EdgeInsets.all(12.0),
        borderRadius: StitchTokens.radius2Xl,
        border: Border.all(
          color: StitchTokens.outlineVariant.withValues(alpha: 0.35),
          width: 1.0,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Container(
                  decoration: BoxDecoration(
                    color: StitchTokens.surfaceContainer,
                    borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
                  ),
                  padding: const EdgeInsets.all(2.5),
                  child: Row(
                    children: [
                      _ModePillButton(
                        title: '合成语音 (TTS)',
                        icon: Icons.volume_up_rounded,
                        isActive: isTts,
                        onTap: () => notifier.setMode(VoiceTaskType.tts),
                      ),
                      _ModePillButton(
                        title: '识别语音 (STT)',
                        icon: Icons.mic_rounded,
                        isActive: !isTts,
                        onTap: () => notifier.setMode(VoiceTaskType.stt),
                      ),
                    ],
                  ),
                ),
                const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      Icons.bolt_rounded,
                      size: 14.0,
                      color: StitchTokens.creditAmber,
                    ),
                    SizedBox(width: 2.0),
                    Text(
                      '${ApiConstants.voiceUnitCost} 积分/次',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                        color: StitchTokens.creditAmber,
                      ),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 10.0),
            if (isTts)
              VoiceTtsComposer(
                state: state,
                notifier: notifier,
                onOpenParamsSheet: () => _openParamsSheet(context),
              )
            else
              VoiceSttComposer(
                state: state,
                notifier: notifier,
              ),
          ],
        ),
      ),
    );
  }
}

class _ModePillButton extends StatelessWidget {
  final String title;
  final IconData icon;
  final bool isActive;
  final VoidCallback onTap;

  const _ModePillButton({
    required this.title,
    required this.icon,
    required this.isActive,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        padding: const EdgeInsets.symmetric(horizontal: 10.0, vertical: 5.0),
        decoration: BoxDecoration(
          color: isActive ? Colors.white : Colors.transparent,
          borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
          boxShadow: isActive
              ? [
                  BoxShadow(
                    color: const Color(0xFF0F172A).withValues(alpha: 0.08),
                    blurRadius: 6.0,
                    offset: const Offset(0, 2),
                  ),
                ]
              : null,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              icon,
              size: 14.0,
              color:
                  isActive ? StitchTokens.primary : StitchTokens.onSurfaceVariant,
            ),
            const SizedBox(width: 4.0),
            Text(
              title,
              style: TextStyle(
                fontSize: 11.5,
                fontWeight: isActive ? FontWeight.w600 : FontWeight.normal,
                color: isActive
                    ? StitchTokens.primary
                    : StitchTokens.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
