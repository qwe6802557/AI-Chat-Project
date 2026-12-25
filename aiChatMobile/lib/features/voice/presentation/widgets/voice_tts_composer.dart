import 'package:flutter/material.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/voice_task_model.dart';
import '../../providers/voice_provider.dart';

/// TTS 文本合成输入区与参数快捷条（持久维护 TextEditingController 避免重建泄漏与输入法跳光标）
class VoiceTtsComposer extends StatefulWidget {
  final VoiceState state;
  final VoiceNotifier notifier;
  final VoidCallback onOpenParamsSheet;

  const VoiceTtsComposer({
    super.key,
    required this.state,
    required this.notifier,
    required this.onOpenParamsSheet,
  });

  @override
  State<VoiceTtsComposer> createState() => _VoiceTtsComposerState();
}

class _VoiceTtsComposerState extends State<VoiceTtsComposer> {
  late final TextEditingController _textController;

  @override
  void initState() {
    super.initState();
    _textController = TextEditingController(text: widget.state.ttsText);
  }

  @override
  void didUpdateWidget(covariant VoiceTtsComposer oldWidget) {
    super.didUpdateWidget(oldWidget);
    // 仅在外部程序重置/回填文本（如提交清空、复用参数或预设模板）时同步控制器，不打断中文输入法组合态
    if (widget.state.ttsText != _textController.text) {
      _textController.value = TextEditingValue(
        text: widget.state.ttsText,
        selection: TextSelection.collapsed(offset: widget.state.ttsText.length),
      );
    }
  }

  @override
  void dispose() {
    _textController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = widget.state;
    final notifier = widget.notifier;
    final canSubmit = state.ttsText.trim().isNotEmpty && !state.isGenerating;
    final voiceName = state.voices
        .firstWhere(
          (v) => v.voiceId == state.ttsVoiceId,
          orElse: () =>
              const VoiceInfoModel(voiceId: '', name: '音色', language: 'zh'),
        )
        .name;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          decoration: BoxDecoration(
            color: StitchTokens.surfaceContainerLow,
            borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
            border: Border.all(
              color: StitchTokens.outlineVariant.withValues(alpha: 0.4),
              width: 1.0,
            ),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 10.0, vertical: 4.0),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: TextField(
                  controller: _textController,
                  onChanged: notifier.setTtsText,
                  minLines: 1,
                  maxLines: 4,
                  maxLength: 2000,
                  buildCounter: (
                    _, {
                    required currentLength,
                    required isFocused,
                    maxLength,
                  }) =>
                      null,
                  style: const TextStyle(
                    fontSize: 13.5,
                    color: StitchTokens.onSurface,
                  ),
                  decoration: const InputDecoration(
                    hintText: '输入要合成语音的文本内容（最长 2000 字）...',
                    hintStyle: TextStyle(
                      fontSize: 13.0,
                      color: StitchTokens.outline,
                    ),
                    border: InputBorder.none,
                    isDense: true,
                    contentPadding: EdgeInsets.symmetric(vertical: 8.0),
                  ),
                ),
              ),
              const SizedBox(width: 6.0),
              GestureDetector(
                onTap: () {
                  if (state.isGenerating) {
                    notifier.stopGeneration();
                  } else if (canSubmit) {
                    notifier.submitTts();
                  }
                },
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 200),
                  width: 34.0,
                  height: 34.0,
                  margin: const EdgeInsets.only(bottom: 4.0),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: state.isGenerating
                        ? StitchTokens.crimsonStop
                        : (canSubmit
                            ? StitchTokens.primary
                            : StitchTokens.surfaceContainer),
                  ),
                  child: Center(
                    child: state.isGenerating
                        ? Container(
                            width: 12.0,
                            height: 12.0,
                            decoration: BoxDecoration(
                              color: Colors.white,
                              borderRadius: BorderRadius.circular(2.0),
                            ),
                          )
                        : Icon(
                            Icons.arrow_upward_rounded,
                            color: canSubmit
                                ? Colors.white
                                : StitchTokens.outline,
                            size: 18.0,
                          ),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 8.0),
        Row(
          children: [
            _VoiceParamChip(
              icon: Icons.record_voice_over_rounded,
              label: voiceName,
              onTap: widget.onOpenParamsSheet,
            ),
            const SizedBox(width: 6.0),
            _VoiceParamChip(
              icon: Icons.speed_rounded,
              label: '${state.ttsSpeed}x',
              onTap: widget.onOpenParamsSheet,
            ),
            const SizedBox(width: 6.0),
            _VoiceParamChip(
              icon: Icons.language_rounded,
              label: state.ttsLanguage == 'zh' ? '中文' : 'English',
              onTap: widget.onOpenParamsSheet,
            ),
            const Spacer(),
            Text(
              '${state.ttsText.length}/2000',
              style: const TextStyle(
                fontSize: 11.0,
                color: StitchTokens.outline,
              ),
            ),
          ],
        ),
        const SizedBox(height: 6.0),
        InkWell(
          borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
          onTap: widget.onOpenParamsSheet,
          child: Container(
            padding:
                const EdgeInsets.symmetric(horizontal: 8.0, vertical: 4.5),
            decoration: BoxDecoration(
              color: StitchTokens.surfaceContainer.withValues(alpha: 0.6),
              borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
              border: Border.all(
                color: StitchTokens.outlineVariant.withValues(alpha: 0.25),
                width: 1.0,
              ),
            ),
            child: Row(
              children: [
                const Icon(
                  Icons.auto_awesome_rounded,
                  size: 13.0,
                  color: StitchTokens.primary,
                ),
                const SizedBox(width: 6.0),
                const Text(
                  '模型: ',
                  style: TextStyle(
                    fontSize: 11.5,
                    color: StitchTokens.outline,
                  ),
                ),
                Expanded(
                  child: Text(
                    state.ttsModel,
                    style: const TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w600,
                      color: StitchTokens.onSurface,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                const SizedBox(width: 6.0),
                const Icon(
                  Icons.tune_rounded,
                  size: 13.0,
                  color: StitchTokens.primary,
                ),
                const SizedBox(width: 2.0),
                const Text(
                  '微调',
                  style: TextStyle(
                    fontSize: 11.0,
                    color: StitchTokens.primary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _VoiceParamChip extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  const _VoiceParamChip({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 7.0, vertical: 3.5),
        decoration: BoxDecoration(
          color: StitchTokens.surfaceContainer,
          borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 12.0, color: StitchTokens.primary),
            const SizedBox(width: 4.0),
            Text(
              label,
              style: const TextStyle(
                fontSize: 11.0,
                color: StitchTokens.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
