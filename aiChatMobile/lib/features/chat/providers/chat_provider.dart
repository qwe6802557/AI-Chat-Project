import 'dart:async';
import 'dart:math' as math;
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show debugPrint, kDebugMode;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/connectivity_provider.dart';
import '../../../core/storage/hive_storage_service.dart';
import '../../auth/providers/auth_provider.dart';
import '../data/chat_repository.dart';
import '../data/file_upload_repository.dart';
import '../domain/chat_message_model.dart';
import '../domain/knowledge_base_model.dart';
import 'chat_attachment_uploader.dart';
import 'chat_send_helper.dart';
import 'chat_state.dart';
import 'chat_stream_accumulator.dart';

export 'chat_state.dart';

final chatRepositoryProvider = Provider<ChatRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  final hiveStorage = ref.watch(hiveStorageServiceProvider);
  return ChatRepository(client, hiveStorage);
});

final chatProvider = StateNotifierProvider<ChatNotifier, ChatState>((ref) {
  final repo = ref.watch(chatRepositoryProvider);
  final fileUploadRepo = ref.watch(fileUploadRepositoryProvider);
  final hiveStorage = ref.watch(hiveStorageServiceProvider);
  final userId = ref.watch(authProvider.select((s) => s.user?.id));
  final notifier = ChatNotifier(repo, fileUploadRepo, hiveStorage, ref, userId);

  final currentUser = ref.read(authProvider).user;
  if (userId != null && currentUser != null) {
    notifier.updateCredits(currentUser.credits.remaining);
    notifier.loadSessions();
    notifier.loadActiveModels();
  }

  ref.listen<(String?, int?)>(
    authProvider.select((s) => (s.user?.id, s.user?.credits.remaining)),
    (prev, next) {
      if (next.$1 == userId && next.$2 != null) {
        notifier.updateCredits(next.$2!);
      }
    },
  );

  ref.listen<NetworkState>(connectivityProvider, (prev, next) {
    if (prev != null && !prev.isOnline && next.isOnline) {
      notifier.flushOfflineQueue();
      notifier.loadSessions();
      notifier.loadActiveModels();
    }
  });
  return notifier;
});

/// 聊天核心业务状态机
class ChatNotifier extends StateNotifier<ChatState> {
  final ChatRepository _repository;
  final FileUploadRepository _fileUploadRepo;
  final HiveStorageService _hiveStorage;
  final Ref _ref;
  final String? _currentUserId;
  CancelToken? _cancelToken;
  StreamSubscription? _streamSubscription;
  Timer? _streamFlushTimer;
  bool _disposed = false;
  static const Duration streamFlushInterval = Duration(milliseconds: 32);

  ChatNotifier(
    this._repository,
    this._fileUploadRepo,
    this._hiveStorage,
    this._ref,
    this._currentUserId,
  ) : super(const ChatState());

  void _cancelStreamFlushTimer() {
    _streamFlushTimer?.cancel();
    _streamFlushTimer = null;
  }

  void updateCredits(int remaining) {
    if (_disposed || !mounted) return;
    state = state.copyWith(creditsRemaining: remaining);
  }

  void setModel(String model) => state = state.copyWith(selectedModel: model);

  /// 同步服务端已启用的对话模型列表，若当前选中模型已停用则自动切换至默认可用模型
  Future<void> loadActiveModels() async {
    try {
      final models = await _repository.getActiveChatModels();
      if (_disposed || !mounted) return;
      String nextModel = state.selectedModel;
      if (models.isNotEmpty && !models.any((m) => m.id == nextModel)) {
        final defaults = models.where((m) => m.isDefault);
        nextModel = defaults.isNotEmpty ? defaults.first.id : models.first.id;
      }
      state = state.copyWith(
        availableModels: models,
        hasLoadedModels: true,
        selectedModel: nextModel,
      );
    } catch (e) {
      if (kDebugMode) {
        debugPrint('[ChatNotifier] 同步启用模型失败，保留当前可用列表: $e');
      }
    }
  }

  void toggleWebSearch() => toggleTool('web_search_v2');

  void toggleTool(String toolId) {
    final list = List<String>.from(state.enabledTools);
    list.contains(toolId) ? list.remove(toolId) : list.add(toolId);
    setEnabledTools(list);
  }

  void enableTool(String toolId) {
    if (!state.enabledTools.contains(toolId)) {
      setEnabledTools([...state.enabledTools, toolId]);
    }
  }

  void disableTool(String toolId) {
    if (state.enabledTools.contains(toolId)) {
      setEnabledTools(state.enabledTools.where((id) => id != toolId).toList());
    }
  }

  void setEnabledTools(List<String> tools) {
    state = state.copyWith(
      enabledTools: tools,
      isWebSearchEnabled: tools.contains('web_search_v2'),
    );
  }

  Future<List<KnowledgeBaseModel>> fetchKnowledgeBases() async {
    try {
      return await _repository.getKnowledgeBases();
    } catch (e) {
      if (kDebugMode) {
        debugPrint('[ChatNotifier] 拉取知识库列表失败: $e');
      }
      return [];
    }
  }

  void toggleKnowledgeBase(String kbId) {
    final list = List<String>.from(state.selectedKnowledgeBaseIds);
    list.contains(kbId) ? list.remove(kbId) : list.add(kbId);
    state = state.copyWith(selectedKnowledgeBaseIds: list);
  }

  void setSelectedKnowledgeBases(List<String> ids) =>
      state = state.copyWith(selectedKnowledgeBaseIds: ids);

  Future<void> pickAndUploadImages() =>
      _pickAndUploadAttachments(ChatAttachmentKind.image);

  Future<void> pickDocument() =>
      _pickAndUploadAttachments(ChatAttachmentKind.document);

  Future<void> _pickAndUploadAttachments(ChatAttachmentKind kind) async {
    if (state.isGenerating) return;
    await ChatAttachmentUploader.runPickAndUploadFlow(
      kind: kind,
      repository: _fileUploadRepo,
      getCurrentAttachments: () => state.pendingAttachments,
      isActive: () => !_disposed && mounted,
      onUpdate: ({pendingAttachments, errorMessage}) {
        state = state.copyWith(
          pendingAttachments: pendingAttachments,
          errorMessage: errorMessage,
        );
      },
    );
  }

  void removeAttachment(String id) => state = state.copyWith(
        pendingAttachments:
            state.pendingAttachments.where((a) => a.id != id).toList(),
      );

  Future<void> loadSessions() async {
    final userId = _currentUserId;
    if (userId == null || _disposed) return;

    // 优先加载当前账号本地快照 (SWR) 实现列表秒开
    final cached = _repository.getCachedSessions(userId);
    if (cached.isNotEmpty && state.sessions.isEmpty) {
      state = state.copyWith(sessions: cached);
      if (state.activeSessionId == null) {
        unawaited(selectSession(cached.first.id));
      }
    }

    try {
      final sessions = await _repository.getSessions(userId);
      if (_disposed || !mounted) return;

      if (sessions.isEmpty) {
        // 新账号或无会话用户必须显式复位激活态与消息列表，避免残留预加载画面
        state = state.copyWith(
          sessions: const [],
          clearActiveSessionId: true,
          messages: const [],
          selectedKnowledgeBaseIds: const [],
          clearWorkflowId: true,
          clearRoleId: true,
        );
        return;
      }

      state = state.copyWith(sessions: sessions);
      final activeStillExists = state.activeSessionId != null &&
          sessions.any((s) => s.id == state.activeSessionId);
      if (!activeStillExists) {
        await selectSession(sessions.first.id);
      }
    } catch (e) {
      if (kDebugMode) {
        debugPrint('[ChatNotifier] 刷新远端会话列表失败: $e');
      }
    }
  }

  Future<void> selectSession(String sessionId) async {
    final userId = _currentUserId;
    if (userId == null || _disposed) return;

    final matches = state.sessions.where((s) => s.id == sessionId);
    final session = matches.isNotEmpty ? matches.first : null;
    final cachedMessages = _repository.getCachedMessages(
      sessionId,
      userId: userId,
    );

    state = state.copyWith(
      activeSessionId: sessionId,
      messages: cachedMessages,
      selectedKnowledgeBaseIds: session?.knowledgeBaseIds ?? [],
      selectedWorkflowId: session?.activeWorkflowId,
      clearWorkflowId: session?.activeWorkflowId == null,
      selectedRoleId: session?.activeRoleId,
      clearRoleId: session?.activeRoleId == null,
    );

    try {
      final messages = await _repository.getSessionMessages(
        sessionId,
        userId: userId,
      );
      if (_disposed || !mounted || state.activeSessionId != sessionId) return;
      state = state.copyWith(messages: messages);
    } catch (e) {
      if (kDebugMode) {
        debugPrint('[ChatNotifier] 拉取会话 $sessionId 消息失败: $e');
      }
    }
  }

  void selectWorkflow(String? workflowId) => state = state.copyWith(
        selectedWorkflowId: workflowId,
        clearWorkflowId: workflowId == null,
        clearRoleId: true,
      );

  void selectRole(String? roleId) => state = state.copyWith(
        selectedRoleId: roleId,
        clearRoleId: roleId == null,
        clearWorkflowId: true,
      );

  void resetOrchestration() =>
      state = state.copyWith(clearWorkflowId: true, clearRoleId: true);

  Future<void> createNewSession() async {
    state = state.copyWith(
      clearActiveSessionId: true,
      messages: [],
      pendingAttachments: [],
      selectedKnowledgeBaseIds: [],
      clearWorkflowId: true,
      clearRoleId: true,
    );
  }

  Future<void> sendMessage(String text) async {
    final preflight = ChatSendHelper.prepareOutbound(
      state: state,
      rawText: text,
    );
    if (preflight.errorMessage != null) {
      state = state.copyWith(errorMessage: preflight.errorMessage);
      return;
    }
    final payload = preflight.payload;
    if (payload == null) return;

    final isOnline = _ref.read(connectivityProvider).isOnline;
    if (!isOnline) {
      await _enqueueOfflineMessage(payload.userMessage);
      return;
    }

    final assistantMessageId = payload.assistantPlaceholder.id;
    state = state.copyWith(
      messages: [
        ...state.messages,
        payload.userMessage,
        payload.assistantPlaceholder,
      ],
      pendingAttachments: [],
      isGenerating: true,
      errorMessage: null,
    );

    _cancelToken = CancelToken();
    final stopwatch = Stopwatch()..start();
    final accumulator = ChatStreamAccumulator(
      isKnowledgeBaseEnabled: payload.isKnowledgeBaseEnabled,
      isWebSearchEnabled: payload.isWebSearchEnabled,
    );

    void commitStreamingSnapshot({bool forceImmediate = false}) {
      if (!forceImmediate) {
        if (_streamFlushTimer == null || !_streamFlushTimer!.isActive) {
          _streamFlushTimer = Timer(
            streamFlushInterval,
            () => commitStreamingSnapshot(forceImmediate: true),
          );
        }
        return;
      }
      _cancelStreamFlushTimer();
      if (_disposed || !mounted) return;

      final updatedMessages = state.messages.map((msg) {
        if (msg.id == assistantMessageId) {
          return accumulator.applyToMessage(
            msg,
            elapsedSeconds: stopwatch.elapsed.inSeconds,
          );
        }
        return msg;
      }).toList();

      state = state.copyWith(messages: updatedMessages);
    }

    try {
      final stream = await _repository.sendStreamMessage(
        message: payload.fullMessage,
        model: state.selectedModel,
        clientRequestId: payload.clientRequestId,
        sessionId: state.activeSessionId,
        fileIds: payload.fileIds,
        webSearch: state.isWebSearchEnabled,
        enabledTools: state.enabledTools,
        knowledgeBaseIds: state.selectedKnowledgeBaseIds,
        workflowId: state.selectedWorkflowId,
        roleId: state.selectedRoleId,
        cancelToken: _cancelToken,
      );

      _streamSubscription = stream.listen(
        (chunk) {
          if (chunk.sessionId != null && state.activeSessionId == null) {
            state = state.copyWith(activeSessionId: chunk.sessionId);
          }

          if (chunk.error != null && chunk.error!.isNotEmpty) {
            commitStreamingSnapshot(forceImmediate: true);
            _handleStreamError(assistantMessageId, chunk.error!);
            return;
          }

          final structuralChanged = accumulator.applyChunk(chunk);
          commitStreamingSnapshot(forceImmediate: structuralChanged);
        },
        onDone: () {
          commitStreamingSnapshot(forceImmediate: true);
          stopwatch.stop();
          _finalizeStreaming(
            assistantMessageId,
            chargedCredits: payload.requiredCredits,
          );
        },
        onError: (err) {
          commitStreamingSnapshot(forceImmediate: true);
          stopwatch.stop();
          if (err is DioException && CancelToken.isCancel(err)) {
            _finalizeStreaming(
              assistantMessageId,
              chargedCredits: payload.requiredCredits,
            );
          } else {
            _handleStreamError(assistantMessageId, err.toString());
          }
        },
      );
    } catch (e) {
      stopwatch.stop();
      _handleStreamError(
        assistantMessageId,
        e.toString().replaceAll('Exception: ', ''),
      );
    }
  }

  Future<void> _enqueueOfflineMessage(ChatMessageModel userMessage) async {
    final offlineUserMsg = userMessage.copyWith(status: MessageStatus.failedOffline);
    state = state.copyWith(
      messages: [...state.messages, offlineUserMsg],
      pendingAttachments: [],
      isGenerating: false,
      errorMessage: '处于离线模式，消息已暂存至待发队列',
    );
    await _hiveStorage.enqueueOfflineMessage(offlineUserMsg, userId: _currentUserId);
    await _persistActiveMessages();
  }

  /// 提交高危工具 HITL 审批裁决并乐观刷新本地卡片状态
  Future<void> decideToolApproval({
    required String approvalId,
    required bool approved,
    String? reason,
  }) async {
    try {
      await _repository.decideToolApproval(
        approvalId: approvalId,
        decision: approved ? 'approved' : 'rejected',
        reason: reason,
      );
      if (_disposed || !mounted) return;
      state = state.copyWith(
        messages: ChatSendHelper.applyToolApprovalDecision(
          state.messages,
          approvalId: approvalId,
          approved: approved,
          reason: reason,
        ),
      );
    } catch (e) {
      if (_disposed || !mounted) return;
      state = state.copyWith(
        errorMessage: '提交工具审批失败: ${e.toString().replaceAll('Exception: ', '')}',
      );
    }
  }

  /// 在流式推理或工具多步循环期间注入即时干预指令 (Steering)
  Future<bool> steerCurrentStream(String message) async {
    final trimmed = message.trim();
    final sessionId = state.activeSessionId;
    if (trimmed.isEmpty ||
        !state.isGenerating ||
        sessionId == null ||
        sessionId.isEmpty) {
      return false;
    }

    try {
      await _repository.steerActiveSession(
        sessionId: sessionId,
        message: trimmed,
      );
      return true;
    } catch (e) {
      if (!_disposed && mounted) {
        state = state.copyWith(
          errorMessage:
              '发送即时干预失败: ${e.toString().replaceAll('Exception: ', '')}',
        );
      }
      return false;
    }
  }

  void stopGeneration() {
    _cancelStreamFlushTimer();
    _cancelToken?.cancel('User stopped generation');
    _streamSubscription?.cancel();
    final sessionId = state.activeSessionId;
    if (sessionId != null && sessionId.isNotEmpty) {
      unawaited(
        _repository.cancelActiveSession(sessionId).catchError((_) {}),
      );
    }
    state = state.copyWith(isGenerating: false);
  }

  void _finalizeStreaming(
    String assistantMessageId, {
    required int chargedCredits,
  }) {
    _cancelStreamFlushTimer();
    if (_disposed || !mounted) return;
    state = state.copyWith(
      isGenerating: false,
      creditsRemaining: math.max(0, state.creditsRemaining - chargedCredits),
      messages: ChatSendHelper.markMessageDone(state.messages, assistantMessageId),
    );
    unawaited(_persistActiveMessages());
  }

  void _handleStreamError(String assistantMessageId, String error) {
    _cancelStreamFlushTimer();
    if (_disposed || !mounted) return;
    state = state.copyWith(
      isGenerating: false,
      messages: ChatSendHelper.markMessageError(state.messages, assistantMessageId, error),
    );
    unawaited(_persistActiveMessages());
  }

  Future<void> _persistActiveMessages() async {
    if (state.activeSessionId != null) {
      await _hiveStorage.saveMessages(
        state.activeSessionId!,
        state.messages,
        userId: _currentUserId,
      );
    }
  }

  Future<void> _dequeueAndResend(ChatMessageModel target) async {
    await _hiveStorage.dequeueOfflineMessage(target.id, userId: _currentUserId);
    if (_disposed || !mounted) return;
    state = state.copyWith(
      messages: state.messages.where((m) => m.id != target.id).toList(),
    );
    await sendMessage(target.content);
  }

  /// 手动重发离线暂存消息
  Future<void> retryMessage(String messageId) async {
    final matches = state.messages.where((m) => m.id == messageId);
    if (matches.isEmpty) return;
    await _dequeueAndResend(matches.first);
  }

  /// 网络恢复时自动冲刷当前用户的离线待发队列
  Future<void> flushOfflineQueue() async {
    if (_disposed || !mounted || _currentUserId == null) return;
    final queue = _hiveStorage.getOfflineQueue(userId: _currentUserId);
    if (queue.isEmpty || state.isGenerating) return;

    for (final offlineMsg in queue) {
      if (offlineMsg.sessionId == state.activeSessionId) {
        await _dequeueAndResend(offlineMsg);
        break;
      }
    }
  }

  Future<void> deleteSession(String sessionId) async {
    await _repository.deleteSession(sessionId, userId: _currentUserId);
    if (_disposed || !mounted) return;
    final deletingActive = state.activeSessionId == sessionId;
    state = state.copyWith(
      sessions: state.sessions.where((s) => s.id != sessionId).toList(),
      clearActiveSessionId: deletingActive,
      messages: deletingActive ? const [] : state.messages,
    );
  }

  @override
  void dispose() {
    _disposed = true;
    _cancelStreamFlushTimer();
    _cancelToken?.cancel();
    _streamSubscription?.cancel();
    super.dispose();
  }
}

/// 底栏再次点击“对话”Tab 或跨页跳转吸底事件通知 Provider
final chatScrollToBottomTriggerProvider = StateProvider<int>((ref) => 0);
