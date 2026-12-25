import 'package:uuid/uuid.dart';
import '../../../core/constants/api_constants.dart';
import '../domain/chat_message_model.dart';
import '../domain/file_attachment_model.dart';
import '../domain/tool_model.dart';
import 'chat_state.dart';

/// 单次发送前校验通过后组装的发信载荷
class ChatOutboundPayload {
  final String clientRequestId;
  final String fullMessage;
  final List<String> fileIds;
  final int requiredCredits;
  final bool isKnowledgeBaseEnabled;
  final bool isWebSearchEnabled;
  final ChatMessageModel userMessage;
  final ChatMessageModel assistantPlaceholder;

  const ChatOutboundPayload({
    required this.clientRequestId,
    required this.fullMessage,
    required this.fileIds,
    required this.requiredCredits,
    required this.isKnowledgeBaseEnabled,
    required this.isWebSearchEnabled,
    required this.userMessage,
    required this.assistantPlaceholder,
  });
}

/// 聊天发信预检结果（要么携带错误文案，要么产出待发载荷）
class ChatSendPreflightResult {
  final ChatOutboundPayload? payload;
  final String? errorMessage;

  const ChatSendPreflightResult({this.payload, this.errorMessage});
}

/// 聊天消息发送预检、载荷拼装与乐观状态更新纯函数辅助
class ChatSendHelper {
  static const Uuid _uuid = Uuid();

  /// 校验当前状态积分、附件上传态并拼装完整提示词与乐观占位消息
  static ChatSendPreflightResult prepareOutbound({
    required ChatState state,
    required String rawText,
  }) {
    final attachmentsToSend = List<AttachmentItem>.from(state.pendingAttachments);
    final trimmed = rawText.trim();
    if ((trimmed.isEmpty && attachmentsToSend.isEmpty) || state.isGenerating) {
      return const ChatSendPreflightResult();
    }

    final matchedModels =
        state.availableModels.where((m) => m.id == state.selectedModel);
    final requiredCredits = matchedModels.isNotEmpty
        ? matchedModels.first.cost
        : ApiConstants.chatMessageCost;
    if (requiredCredits > 0 && state.creditsRemaining < requiredCredits) {
      final isDynamic = matchedModels.isNotEmpty &&
          matchedModels.first.billingMode == 'token_usage_with_reserve';
      return ChatSendPreflightResult(
        errorMessage: isDynamic
            ? '积分余额不足，该模型起步需消耗 $requiredCredits 积分'
            : '积分余额不足，单次对话需消耗 $requiredCredits 积分',
      );
    }

    final hasPendingUpload = attachmentsToSend.any(
      (a) => a.status == AttachmentUploadStatus.uploading,
    );
    if (hasPendingUpload) {
      return const ChatSendPreflightResult(
        errorMessage: '附件正在上传解析中，请稍候再发送',
      );
    }

    final fileIds = attachmentsToSend
        .where((a) => a.serverFileId != null)
        .map((a) => a.serverFileId!)
        .toList();

    final effectiveText = trimmed.isNotEmpty
        ? trimmed
        : (attachmentsToSend.any((a) => a.isImage)
            ? '请分析我发送的图片'
            : '请阅读并分析我上传的文档内容');

    final promptBuffer = StringBuffer(effectiveText);
    for (final doc in attachmentsToSend.where(
      (a) => !a.isImage && a.serverFileId == null && a.textContent != null,
    )) {
      promptBuffer.write('\n\n[附件: ${doc.name}]\n```\n${doc.textContent}\n```');
    }

    final isKbEnabled = state.selectedKnowledgeBaseIds.isNotEmpty;
    final isWebSearch = state.isWebSearchEnabled;
    final hasSearchFeature = isKbEnabled || isWebSearch;
    final now = DateTime.now();

    return ChatSendPreflightResult(
      payload: ChatOutboundPayload(
        clientRequestId: _uuid.v4(),
        fullMessage: promptBuffer.toString(),
        fileIds: fileIds,
        requiredCredits: requiredCredits,
        isKnowledgeBaseEnabled: isKbEnabled,
        isWebSearchEnabled: isWebSearch,
        userMessage: ChatMessageModel(
          id: _uuid.v4(),
          sessionId: state.activeSessionId ?? '',
          role: 'user',
          content: trimmed.isNotEmpty ? trimmed : '',
          createdAt: now,
          attachments: attachmentsToSend,
        ),
        assistantPlaceholder: ChatMessageModel(
          id: _uuid.v4(),
          sessionId: state.activeSessionId ?? '',
          role: 'assistant',
          content: '',
          model: state.selectedModel,
          status: MessageStatus.streaming,
          createdAt: now,
          searchStatus: hasSearchFeature ? 'searching' : null,
          isKnowledgeBaseEnabled: isKbEnabled,
          isWebSearchEnabled: isWebSearch,
        ),
      ),
    );
  }

  /// 对指定审批单号执行乐观工具卡片状态更新
  static List<ChatMessageModel> applyToolApprovalDecision(
    List<ChatMessageModel> messages, {
    required String approvalId,
    required bool approved,
    String? reason,
  }) {
    return messages.map((msg) {
      if (!msg.toolCalls.any((t) => t.approvalId == approvalId)) {
        return msg;
      }
      final nextTools = msg.toolCalls.map((t) {
        if (t.approvalId != approvalId) return t;
        return t.copyWith(
          status: approved ? 'executing' : 'rejected',
          result: approved
              ? t.result
              : ToolExecutionResultModel(
                  status: 'error',
                  error: reason ?? '操作者已拒绝执行此高危工具',
                ),
        );
      }).toList();
      return msg.copyWith(toolCalls: nextTools);
    }).toList();
  }

  /// 将目标助手消息标记为流式完成态
  static List<ChatMessageModel> markMessageDone(
    List<ChatMessageModel> messages,
    String assistantMessageId,
  ) {
    return messages.map((msg) {
      if (msg.id != assistantMessageId) return msg;
      return msg.copyWith(
        status: MessageStatus.done,
        searchStatus: msg.sources.isNotEmpty ? 'done' : null,
      );
    }).toList();
  }

  /// 将目标助手消息标记为流式异常态
  static List<ChatMessageModel> markMessageError(
    List<ChatMessageModel> messages,
    String assistantMessageId,
    String error,
  ) {
    return messages.map((msg) {
      if (msg.id != assistantMessageId) return msg;
      return msg.copyWith(
        status: MessageStatus.error,
        errorMessage: error,
      );
    }).toList();
  }
}
