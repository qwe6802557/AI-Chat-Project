import 'dart:typed_data';
import '../domain/voice_task_model.dart';

/// 历史流筛选枚举
enum VoiceFilter {
  all,
  tts,
  stt;

  String get label {
    switch (this) {
      case VoiceFilter.all:
        return '全部';
      case VoiceFilter.tts:
        return '语音合成 TTS';
      case VoiceFilter.stt:
        return '语音识别 STT';
    }
  }
}

/// STT 输入方式
enum SttInputMethod {
  record,
  upload;
}

/// 语音工作台不可变状态载体
class VoiceState {
  final List<VoiceTaskModel> tasks;
  final List<VoiceInfoModel> voices;
  final bool isLoading;
  final bool isGenerating;
  final VoiceTaskType generatingType;
  final int generatingElapsedSeconds;
  final VoiceFilter currentFilter;
  final VoiceTaskType currentMode;

  final String ttsText;
  final String ttsVoiceId;
  final double ttsSpeed;
  final String ttsLanguage;
  final String ttsModel;

  final SttInputMethod sttMethod;
  final String sttLanguage;
  final String sttModel;
  final bool isRecording;
  final int recordingElapsedSeconds;
  final String? recordedFilePath;
  final Uint8List? recordedFileBytes;
  final String? selectedFileName;
  final Uint8List? selectedFileBytes;
  final int? selectedFileSize;

  final String? errorMessage;

  const VoiceState({
    this.tasks = const [],
    this.voices = const [],
    this.isLoading = false,
    this.isGenerating = false,
    this.generatingType = VoiceTaskType.tts,
    this.generatingElapsedSeconds = 0,
    this.currentFilter = VoiceFilter.all,
    this.currentMode = VoiceTaskType.tts,
    this.ttsText = '',
    this.ttsVoiceId = '',
    this.ttsSpeed = 1.0,
    this.ttsLanguage = 'zh',
    this.ttsModel = 'grok-voice-think-fast-1.0',
    this.sttMethod = SttInputMethod.record,
    this.sttLanguage = 'zh',
    this.sttModel = 'grok-stt',
    this.isRecording = false,
    this.recordingElapsedSeconds = 0,
    this.recordedFilePath,
    this.recordedFileBytes,
    this.selectedFileName,
    this.selectedFileBytes,
    this.selectedFileSize,
    this.errorMessage,
  });

  VoiceState copyWith({
    List<VoiceTaskModel>? tasks,
    List<VoiceInfoModel>? voices,
    bool? isLoading,
    bool? isGenerating,
    VoiceTaskType? generatingType,
    int? generatingElapsedSeconds,
    VoiceFilter? currentFilter,
    VoiceTaskType? currentMode,
    String? ttsText,
    String? ttsVoiceId,
    double? ttsSpeed,
    String? ttsLanguage,
    String? ttsModel,
    SttInputMethod? sttMethod,
    String? sttLanguage,
    String? sttModel,
    bool? isRecording,
    int? recordingElapsedSeconds,
    String? recordedFilePath,
    bool clearRecordedFilePath = false,
    Uint8List? recordedFileBytes,
    bool clearRecordedFileBytes = false,
    String? selectedFileName,
    bool clearSelectedFileName = false,
    Uint8List? selectedFileBytes,
    bool clearSelectedFileBytes = false,
    int? selectedFileSize,
    bool clearSelectedFileSize = false,
    String? errorMessage,
    bool clearErrorMessage = false,
  }) {
    return VoiceState(
      tasks: tasks ?? this.tasks,
      voices: voices ?? this.voices,
      isLoading: isLoading ?? this.isLoading,
      isGenerating: isGenerating ?? this.isGenerating,
      generatingType: generatingType ?? this.generatingType,
      generatingElapsedSeconds:
          generatingElapsedSeconds ?? this.generatingElapsedSeconds,
      currentFilter: currentFilter ?? this.currentFilter,
      currentMode: currentMode ?? this.currentMode,
      ttsText: ttsText ?? this.ttsText,
      ttsVoiceId: ttsVoiceId ?? this.ttsVoiceId,
      ttsSpeed: ttsSpeed ?? this.ttsSpeed,
      ttsLanguage: ttsLanguage ?? this.ttsLanguage,
      ttsModel: ttsModel ?? this.ttsModel,
      sttMethod: sttMethod ?? this.sttMethod,
      sttLanguage: sttLanguage ?? this.sttLanguage,
      sttModel: sttModel ?? this.sttModel,
      isRecording: isRecording ?? this.isRecording,
      recordingElapsedSeconds:
          recordingElapsedSeconds ?? this.recordingElapsedSeconds,
      recordedFilePath: clearRecordedFilePath
          ? null
          : (recordedFilePath ?? this.recordedFilePath),
      recordedFileBytes: clearRecordedFileBytes
          ? null
          : (recordedFileBytes ?? this.recordedFileBytes),
      selectedFileName: clearSelectedFileName
          ? null
          : (selectedFileName ?? this.selectedFileName),
      selectedFileBytes: clearSelectedFileBytes
          ? null
          : (selectedFileBytes ?? this.selectedFileBytes),
      selectedFileSize: clearSelectedFileSize
          ? null
          : (selectedFileSize ?? this.selectedFileSize),
      errorMessage:
          clearErrorMessage ? null : (errorMessage ?? this.errorMessage),
    );
  }
}
