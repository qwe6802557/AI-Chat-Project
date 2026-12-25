import '../../../core/constants/api_constants.dart';
import '../domain/chat_message_model.dart';
import '../domain/chat_session_model.dart';
import '../domain/file_attachment_model.dart';
import '../domain/model_info.dart';

/// 聊天核心不可变状态模型
class ChatState {
  final String? activeSessionId;
  final List<ChatSessionModel> sessions;
  final List<ChatMessageModel> messages;
  final bool isGenerating;
  final String selectedModel;
  final List<ModelInfo> availableModels;
  final bool hasLoadedModels;
  final int creditsRemaining;
  final String? errorMessage;
  final List<AttachmentItem> pendingAttachments;
  final bool isWebSearchEnabled;
  final List<String> enabledTools;
  final List<String> selectedKnowledgeBaseIds;
  final String? selectedWorkflowId;
  final String? selectedRoleId;

  const ChatState({
    this.activeSessionId,
    this.sessions = const [],
    this.messages = const [],
    this.isGenerating = false,
    this.selectedModel = ApiConstants.defaultChatModel,
    this.availableModels = const [],
    this.hasLoadedModels = false,
    this.creditsRemaining = 1000,
    this.errorMessage,
    this.pendingAttachments = const [],
    this.isWebSearchEnabled = true,
    this.enabledTools = const ['web_search_v2'],
    this.selectedKnowledgeBaseIds = const [],
    this.selectedWorkflowId,
    this.selectedRoleId,
  });

  ChatState copyWith({
    String? activeSessionId,
    bool clearActiveSessionId = false,
    List<ChatSessionModel>? sessions,
    List<ChatMessageModel>? messages,
    bool? isGenerating,
    String? selectedModel,
    List<ModelInfo>? availableModels,
    bool? hasLoadedModels,
    int? creditsRemaining,
    String? errorMessage,
    List<AttachmentItem>? pendingAttachments,
    bool? isWebSearchEnabled,
    List<String>? enabledTools,
    List<String>? selectedKnowledgeBaseIds,
    String? selectedWorkflowId,
    bool clearWorkflowId = false,
    String? selectedRoleId,
    bool clearRoleId = false,
  }) {
    return ChatState(
      activeSessionId: clearActiveSessionId
          ? null
          : (activeSessionId ?? this.activeSessionId),
      sessions: sessions ?? this.sessions,
      messages: messages ?? this.messages,
      isGenerating: isGenerating ?? this.isGenerating,
      selectedModel: selectedModel ?? this.selectedModel,
      availableModels: availableModels ?? this.availableModels,
      hasLoadedModels: hasLoadedModels ?? this.hasLoadedModels,
      creditsRemaining: creditsRemaining ?? this.creditsRemaining,
      errorMessage: errorMessage,
      pendingAttachments: pendingAttachments ?? this.pendingAttachments,
      isWebSearchEnabled: isWebSearchEnabled ?? this.isWebSearchEnabled,
      enabledTools: enabledTools ?? this.enabledTools,
      selectedKnowledgeBaseIds:
          selectedKnowledgeBaseIds ?? this.selectedKnowledgeBaseIds,
      selectedWorkflowId: clearWorkflowId
          ? null
          : (selectedWorkflowId ?? this.selectedWorkflowId),
      selectedRoleId:
          clearRoleId ? null : (selectedRoleId ?? this.selectedRoleId),
    );
  }
}
