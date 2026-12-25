import 'package:flutter/material.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../providers/voice_provider.dart';

/// STT 语音识别控制台（支持麦克风现场录制与本地音频上传双模式）
class VoiceSttComposer extends StatelessWidget {
  final VoiceState state;
  final VoiceNotifier notifier;

  const VoiceSttComposer({
    super.key,
    required this.state,
    required this.notifier,
  });

  String _formatTimer(int seconds) {
    final m = (seconds ~/ 60).toString().padLeft(2, '0');
    final s = (seconds % 60).toString().padLeft(2, '0');
    return '$m:$s';
  }

  String _formatFileSize(int bytes) {
    if (bytes < 1024) return '$bytes B';
    if (bytes < 1024 * 1024) {
      return '${(bytes / 1024).toStringAsFixed(1)} KB';
    }
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }

  @override
  Widget build(BuildContext context) {
    final canSubmit = ((state.sttMethod == SttInputMethod.record &&
                state.recordedFileBytes != null) ||
            (state.sttMethod == SttInputMethod.upload &&
                state.selectedFileBytes != null)) &&
        !state.isGenerating;

    return Container(
      padding: const EdgeInsets.all(12.0),
      decoration: BoxDecoration(
        color: StitchTokens.surfaceContainerLow,
        borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
        border: Border.all(
          color: StitchTokens.outlineVariant.withValues(alpha: 0.4),
          width: 1.0,
        ),
      ),
      child: Column(
        children: [
          Row(
            children: [
              _SttSubMethodTab(
                title: '麦克风录音',
                icon: Icons.mic_rounded,
                isSelected: state.sttMethod == SttInputMethod.record,
                onTap: () => notifier.setSttMethod(SttInputMethod.record),
              ),
              const SizedBox(width: 8.0),
              _SttSubMethodTab(
                title: '本地音频上传',
                icon: Icons.upload_file_rounded,
                isSelected: state.sttMethod == SttInputMethod.upload,
                onTap: () => notifier.setSttMethod(SttInputMethod.upload),
              ),
            ],
          ),
          const SizedBox(height: 12.0),
          if (state.sttMethod == SttInputMethod.record)
            _buildRecordPanel()
          else
            _buildUploadPanel(),
          const SizedBox(height: 10.0),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  const Text(
                    '识别语言: ',
                    style: TextStyle(
                      fontSize: 11.5,
                      color: StitchTokens.onSurfaceVariant,
                    ),
                  ),
                  DropdownButton<String>(
                    value: state.sttLanguage,
                    isDense: true,
                    underline: const SizedBox.shrink(),
                    style: const TextStyle(
                      fontSize: 12.0,
                      color: StitchTokens.primary,
                      fontWeight: FontWeight.w600,
                    ),
                    items: const [
                      DropdownMenuItem(value: 'zh', child: Text('中文')),
                      DropdownMenuItem(value: 'en', child: Text('English')),
                    ],
                    onChanged: (val) {
                      if (val != null) notifier.setSttLanguage(val);
                    },
                  ),
                ],
              ),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: state.isGenerating
                      ? StitchTokens.crimsonStop
                      : (canSubmit
                          ? StitchTokens.primary
                          : StitchTokens.surfaceContainer),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14.0,
                    vertical: 8.0,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
                  ),
                ),
                onPressed: () {
                  if (state.isGenerating) {
                    notifier.stopGeneration();
                  } else if (canSubmit) {
                    notifier.submitStt();
                  }
                },
                icon: state.isGenerating
                    ? Container(
                        width: 10.0,
                        height: 10.0,
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(2.0),
                        ),
                      )
                    : const Icon(Icons.arrow_upward_rounded, size: 16.0),
                label: Text(
                  state.isGenerating ? '中止识别' : '开始转写',
                  style: const TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildRecordPanel() {
    if (!state.isRecording && state.recordedFileBytes == null) {
      return InkWell(
        borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
        onTap: notifier.startRecording,
        child: const Padding(
          padding: EdgeInsets.symmetric(vertical: 8.0),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(Icons.mic_rounded, size: 22.0, color: StitchTokens.primary),
              SizedBox(width: 6.0),
              Text(
                '点击开始录制现场语音',
                style: TextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w600,
                  color: StitchTokens.primary,
                ),
              ),
            ],
          ),
        ),
      );
    }

    if (state.isRecording) {
      return Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          GestureDetector(
            onTap: notifier.stopRecording,
            child: Container(
              width: 36.0,
              height: 36.0,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                color: StitchTokens.crimsonStop,
              ),
              child: Center(
                child: Container(
                  width: 14.0,
                  height: 14.0,
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(2.0),
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 12.0),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '录音中 · ${_formatTimer(state.recordingElapsedSeconds)}',
                style: const TextStyle(
                  fontSize: 13.0,
                  fontWeight: FontWeight.w600,
                  color: StitchTokens.crimsonStop,
                ),
              ),
              const Text(
                '点击红色按钮完成录制',
                style: TextStyle(fontSize: 11.0, color: StitchTokens.outline),
              ),
            ],
          ),
        ],
      );
    }

    return Row(
      children: [
        const Icon(
          Icons.check_circle_rounded,
          size: 18.0,
          color: StitchTokens.playbackEmerald,
        ),
        const SizedBox(width: 6.0),
        const Expanded(
          child: Text(
            '录音完成，可直接发起识别',
            style: TextStyle(fontSize: 12.5, color: StitchTokens.onSurface),
          ),
        ),
        TextButton.icon(
          style: TextButton.styleFrom(
            foregroundColor: StitchTokens.primary,
            padding: const EdgeInsets.symmetric(horizontal: 8.0),
          ),
          icon: const Icon(Icons.refresh_rounded, size: 16.0),
          label: const Text('重录', style: TextStyle(fontSize: 12.0)),
          onPressed: notifier.resetRecording,
        ),
      ],
    );
  }

  Widget _buildUploadPanel() {
    if (state.selectedFileBytes == null) {
      return InkWell(
        borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
        onTap: notifier.pickAudioFile,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(vertical: 12.0),
          decoration: BoxDecoration(
            border: Border.all(
              color: StitchTokens.outlineVariant.withValues(alpha: 0.6),
              style: BorderStyle.solid,
              width: 1.0,
            ),
            borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
          ),
          child: const Column(
            children: [
              Icon(
                Icons.cloud_upload_outlined,
                size: 26.0,
                color: StitchTokens.primary,
              ),
              SizedBox(height: 4.0),
              Text(
                '点击选取音频文件',
                style: TextStyle(
                  fontSize: 13.0,
                  fontWeight: FontWeight.w600,
                  color: StitchTokens.primary,
                ),
              ),
              SizedBox(height: 2.0),
              Text(
                '支持 MP3 / WAV / M4A / WEBM / OGG，单个文件不超过 50MB',
                style: TextStyle(fontSize: 10.5, color: StitchTokens.outline),
              ),
            ],
          ),
        ),
      );
    }

    return Row(
      children: [
        const Icon(
          Icons.audio_file_rounded,
          size: 22.0,
          color: StitchTokens.primary,
        ),
        const SizedBox(width: 8.0),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                state.selectedFileName ?? '已选音频',
                style: const TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              if (state.selectedFileSize != null)
                Text(
                  _formatFileSize(state.selectedFileSize!),
                  style: const TextStyle(
                    fontSize: 10.5,
                    color: StitchTokens.outline,
                  ),
                ),
            ],
          ),
        ),
        IconButton(
          icon: const Icon(Icons.close_rounded, size: 18.0),
          onPressed: notifier.clearSelectedFile,
        ),
      ],
    );
  }
}

class _SttSubMethodTab extends StatelessWidget {
  final String title;
  final IconData icon;
  final bool isSelected;
  final VoidCallback onTap;

  const _SttSubMethodTab({
    required this.title,
    required this.icon,
    required this.isSelected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 6.0),
          decoration: BoxDecoration(
            color: isSelected
                ? StitchTokens.primary.withValues(alpha: 0.1)
                : Colors.transparent,
            borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
            border: Border.all(
              color: isSelected
                  ? StitchTokens.primary
                  : StitchTokens.outlineVariant.withValues(alpha: 0.4),
              width: 1.0,
            ),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                icon,
                size: 15.0,
                color: isSelected
                    ? StitchTokens.primary
                    : StitchTokens.onSurfaceVariant,
              ),
              const SizedBox(width: 4.0),
              Text(
                title,
                style: TextStyle(
                  fontSize: 12.0,
                  fontWeight:
                      isSelected ? FontWeight.w600 : FontWeight.normal,
                  color: isSelected
                      ? StitchTokens.primary
                      : StitchTokens.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
