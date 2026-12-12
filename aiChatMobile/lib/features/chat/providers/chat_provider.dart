import 'dart:async';
import 'dart:io';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';
import '../../../core/constants/api_constants.dart';
import '../../auth/providers/auth_provider.dart';
import '../data/chat_repository.dart';
import '../data/file_upload_repository.dart';
import '../domain/chat_message_model.dart';
import '../domain/chat_session_model.dart';
import '../domain/file_attachment_model.dart';
import '../domain/swarm_timeline_event_model.dart';
import '../domain/tool_model.dart';
import '../domain/knowledge_base_model.dart';
import '../presentation/widgets/model_switcher_bottom_sheet.dart';
import '../../../core/storage/hive_storage_service.dart';
import '../../../core/network/connectivity_provider.dart';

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
      activeSessionId: clearActiveSessionId ? null : (activeSessionId ?? this.activeSessionId),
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
      selectedRoleId: clearRoleId ? null : (selectedRoleId ?? this.selectedRoleId),
    );
  }
}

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

  void _cancelStreamFlushTimer() {
    _streamFlushTimer?.cancel();
    _streamFlushTimer = null;
  }

  ChatNotifier(
    this._repository,
    this._fileUploadRepo,
    this._hiveStorage,
    this._ref,
    this._currentUserId,
  ) : super(const ChatState());

  void updateCredits(int remaining) {
    if (_disposed || !mounted) return;
    state = state.copyWith(creditsRemaining: remaining);
  }

  void setModel(String model) {
    state = state.copyWith(selectedModel: model);
  }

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
    } catch (_) {
      // 弱网或未鉴权阶段保留当前可用模型状态
    }
  }

  void toggleWebSearch() {
    toggleTool('web_search_v2');
  }

  void toggleTool(String toolId) {
    final list = List<String>.from(state.enabledTools);
    if (list.contains(toolId)) {
      list.remove(toolId);
    } else {
      list.add(toolId);
    }
    state = state.copyWith(
      enabledTools: list,
      isWebSearchEnabled: list.contains('web_search_v2'),
    );
  }

  void enableTool(String toolId) {
    if (!state.enabledTools.contains(toolId)) {
      final list = [...state.enabledTools, toolId];
      state = state.copyWith(
        enabledTools: list,
        isWebSearchEnabled: list.contains('web_search_v2'),
      );
    }
  }

  void disableTool(String toolId) {
    if (state.enabledTools.contains(toolId)) {
      final list = state.enabledTools.where((id) => id != toolId).toList();
      state = state.copyWith(
        enabledTools: list,
        isWebSearchEnabled: list.contains('web_search_v2'),
      );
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
    } catch (_) {
      return [];
    }
  }

  void toggleKnowledgeBase(String kbId) {
    final list = List<String>.from(state.selectedKnowledgeBaseIds);
    if (list.contains(kbId)) {
      list.remove(kbId);
    } else {
      list.add(kbId);
    }
    state = state.copyWith(selectedKnowledgeBaseIds: list);
  }

  void setSelectedKnowledgeBases(List<String> ids) {
    state = state.copyWith(selectedKnowledgeBaseIds: ids);
  }

  Future<void> pickAndUploadImages() async {
    if (state.isGenerating) return;

    final currentTotal = state.pendingAttachments.length;
    if (currentTotal >= 4) {
      state = state.copyWith(errorMessage: '最多只能同时添加 4 个附件');
      return;
    }

    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.image,
        allowMultiple: true,
        withData: true,
      );

      if (result == null || result.files.isEmpty) return;

      final validFiles = <PlatformFile>[];
      for (final f in result.files) {
        if (f.size > 10 * 1024 * 1024) {
          state = state.copyWith(errorMessage: '图片 ${f.name} 超过 10MB 限制');
          continue;
        }
        validFiles.add(f);
      }

      final availableSlots = 4 - currentTotal;
      final filesToUpload = validFiles.take(availableSlots).toList();
      if (filesToUpload.isEmpty) return;

      final newItems = <AttachmentItem>[];
      for (final f in filesToUpload) {
        Uint8List? fileBytes = f.bytes;
        String? filePath;
        if (!kIsWeb) {
          filePath = f.path;
          if (fileBytes == null && filePath != null) {
            fileBytes = await File(filePath).readAsBytes();
          }
        }

        newItems.add(
          AttachmentItem(
            id: const Uuid().v4(),
            localPath: filePath,
            bytes: fileBytes,
            name: f.name,
            sizeBytes: f.size,
            isImage: true,
            status: AttachmentUploadStatus.uploading,
          ),
        );
      }

      state = state.copyWith(
        pendingAttachments: [...state.pendingAttachments, ...newItems],
        errorMessage: null,
      );

      try {
        final uploadPayloads = newItems.map((item) {
          return UploadFileInput(
            name: item.name,
            bytes: item.bytes,
            filePath: item.localPath,
          );
        }).toList();

        final uploadResults = await _fileUploadRepo.uploadImages(uploadPayloads);
        if (uploadResults.isEmpty) {
          throw Exception('服务器未返回有效上传数据');
        }

        final updatedList = List<AttachmentItem>.from(state.pendingAttachments);
        for (var i = 0; i < newItems.length && i < uploadResults.length; i++) {
          final targetIndex = updatedList.indexWhere((item) => item.id == newItems[i].id);
          if (targetIndex != -1) {
            updatedList[targetIndex] = updatedList[targetIndex].copyWith(
              serverFileId: uploadResults[i].id,
              serverUrl: uploadResults[i].url,
              mimeType: uploadResults[i].mime,
              status: AttachmentUploadStatus.success,
            );
          }
        }
        state = state.copyWith(pendingAttachments: updatedList);
      } catch (e) {
        final updatedList = state.pendingAttachments.map((item) {
          if (newItems.any((ni) => ni.id == item.id)) {
            return item.copyWith(
              status: AttachmentUploadStatus.error,
              errorMessage: e.toString().replaceAll('Exception: ', ''),
            );
          }
          return item;
        }).toList();
        state = state.copyWith(
          pendingAttachments: updatedList,
          errorMessage: '图片上传失败: ${e.toString().replaceAll('Exception: ', '')}',
        );
      }
    } catch (e) {
      state = state.copyWith(errorMessage: '选取图片失败: $e');
    }
  }

  Future<void> pickDocument() async {
    if (state.isGenerating) return;

    final currentTotal = state.pendingAttachments.length;
    if (currentTotal >= 4) {
      state = state.copyWith(errorMessage: '最多只能同时添加 4 个附件');
      return;
    }

    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowMultiple: true,
        allowedExtensions: [
          'pdf', 'docx', 'txt', 'md', 'markdown', 'csv', 'json', 'xml',
          'yaml', 'yml', 'log', 'ts', 'tsx', 'js', 'jsx', 'vue', 'py',
          'dart', 'java', 'go', 'rs', 'c', 'cpp', 'h', 'sql', 'sh',
          'html', 'css', 'scss', 'env'
        ],
        withData: true,
      );

      if (result == null || result.files.isEmpty) return;

      final validFiles = <PlatformFile>[];
      for (final f in result.files) {
        if (f.size > 10 * 1024 * 1024) {
          state = state.copyWith(errorMessage: '文档 ${f.name} 超过 10MB 限制');
          continue;
        }
        validFiles.add(f);
      }

      final availableSlots = 4 - currentTotal;
      final filesToUpload = validFiles.take(availableSlots).toList();
      if (filesToUpload.isEmpty) return;

      final newItems = <AttachmentItem>[];
      for (final f in filesToUpload) {
        Uint8List? fileBytes = f.bytes;
        String? filePath;
        if (!kIsWeb) {
          filePath = f.path;
          if (fileBytes == null && filePath != null) {
            fileBytes = await File(filePath).readAsBytes();
          }
        }

        newItems.add(
          AttachmentItem(
            id: const Uuid().v4(),
            localPath: filePath,
            bytes: fileBytes,
            name: f.name,
            sizeBytes: f.size,
            isImage: false,
            status: AttachmentUploadStatus.uploading,
          ),
        );
      }

      state = state.copyWith(
        pendingAttachments: [...state.pendingAttachments, ...newItems],
        errorMessage: null,
      );

      try {
        final uploadPayloads = newItems.map((item) {
          return UploadFileInput(
            name: item.name,
            bytes: item.bytes,
            filePath: item.localPath,
          );
        }).toList();

        final uploadResults = await _fileUploadRepo.uploadImages(uploadPayloads);
        if (uploadResults.isEmpty) {
          throw Exception('服务器未返回有效文档解析数据');
        }

        final updatedList = List<AttachmentItem>.from(state.pendingAttachments);
        for (var i = 0; i < newItems.length && i < uploadResults.length; i++) {
          final targetIndex = updatedList.indexWhere((item) => item.id == newItems[i].id);
          if (targetIndex != -1) {
            updatedList[targetIndex] = updatedList[targetIndex].copyWith(
              serverFileId: uploadResults[i].id,
              serverUrl: uploadResults[i].url,
              mimeType: uploadResults[i].mime,
              charCount: uploadResults[i].charCount,
              textContent: uploadResults[i].extractedText,
              status: AttachmentUploadStatus.success,
            );
          }
        }
        state = state.copyWith(pendingAttachments: updatedList);
      } catch (e) {
        final updatedList = state.pendingAttachments.map((item) {
          if (newItems.any((ni) => ni.id == item.id)) {
            return item.copyWith(
              status: AttachmentUploadStatus.error,
              errorMessage: e.toString().replaceAll('Exception: ', ''),
            );
          }
          return item;
        }).toList();
        state = state.copyWith(
          pendingAttachments: updatedList,
          errorMessage: '文档上传解析失败: ${e.toString().replaceAll('Exception: ', '')}',
        );
      }
    } catch (e) {
      state = state.copyWith(errorMessage: '选取文档失败: $e');
    }
  }

  void removeAttachment(String id) {
    state = state.copyWith(
      pendingAttachments: state.pendingAttachments.where((a) => a.id != id).toList(),
    );
  }

  Future<void> loadSessions() async {
    final userId = _currentUserId;
    if (userId == null || _disposed) return;

    // 优先加载当前账号的本地快照 (SWR) 秒开
    final cached = _repository.getCachedSessions(userId);
    if (cached.isNotEmpty && state.sessions.isEmpty) {
      state = state.copyWith(sessions: cached);
      if (state.activeSessionId == null) {
        unawaited(selectSession(cached.first.id));
      }
    }

    try {
      final sessions = await _repository.getSessions(userId);
      if (_disposed) return;

      if (sessions.isEmpty) {
        // 新账号或无会话用户必须显式复位激活态与消息列表，避免残留本地预加载画面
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
      final activeStillExists =
          state.activeSessionId != null &&
          sessions.any((s) => s.id == state.activeSessionId);
      if (!activeStillExists) {
        await selectSession(sessions.first.id);
      }
    } catch (_) {}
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
      if (_disposed || state.activeSessionId != sessionId) return;
      state = state.copyWith(messages: messages);
    } catch (_) {}
  }

  void selectWorkflow(String? workflowId) {
    state = state.copyWith(
      selectedWorkflowId: workflowId,
      clearWorkflowId: workflowId == null,
      clearRoleId: true,
    );
  }

  void selectRole(String? roleId) {
    state = state.copyWith(
      selectedRoleId: roleId,
      clearRoleId: roleId == null,
      clearWorkflowId: true,
    );
  }

  void resetOrchestration() {
    state = state.copyWith(clearWorkflowId: true, clearRoleId: true);
  }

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
    final attachmentsToSend = List<AttachmentItem>.from(state.pendingAttachments);
    final trimmed = text.trim();
    if ((trimmed.isEmpty && attachmentsToSend.isEmpty) || state.isGenerating) return;

    final matchedModels = state.availableModels.where((m) => m.id == state.selectedModel);
    final requiredCredits = matchedModels.isNotEmpty
        ? matchedModels.first.cost
        : ApiConstants.chatMessageCost;
    if (requiredCredits > 0 && state.creditsRemaining < requiredCredits) {
      final isDynamic = matchedModels.isNotEmpty &&
          matchedModels.first.billingMode == 'token_usage_with_reserve';
      state = state.copyWith(
        errorMessage: isDynamic
            ? '积分余额不足，该模型起步需消耗 $requiredCredits 积分'
            : '积分余额不足，单次对话需消耗 $requiredCredits 积分',
      );
      return;
    }

    final hasPendingUpload = attachmentsToSend.any(
      (a) => a.status == AttachmentUploadStatus.uploading,
    );
    if (hasPendingUpload) {
      state = state.copyWith(errorMessage: '附件正在上传解析中，请稍候再发送');
      return;
    }

    final fileIds = attachmentsToSend
        .where((a) => a.serverFileId != null)
        .map((a) => a.serverFileId!)
        .toList();

    final effectiveText = trimmed.isNotEmpty
        ? trimmed
        : (attachmentsToSend.any((a) => a.isImage) ? '请分析我发送的图片' : '请阅读并分析我上传的文档内容');

    final promptBuffer = StringBuffer(effectiveText);
    for (final doc in attachmentsToSend.where(
      (a) => !a.isImage && a.serverFileId == null && a.textContent != null,
    )) {
      promptBuffer.write('\n\n[附件: ${doc.name}]\n```\n${doc.textContent}\n```');
    }
    final fullMessage = promptBuffer.toString();

    final clientRequestId = const Uuid().v4();
    final userMessage = ChatMessageModel(
      id: const Uuid().v4(),
      sessionId: state.activeSessionId ?? '',
      role: 'user',
      content: trimmed.isNotEmpty ? trimmed : '',
      createdAt: DateTime.now(),
      attachments: attachmentsToSend,
    );

    final isKbEnabled = state.selectedKnowledgeBaseIds.isNotEmpty;
    final isWebSearch = state.isWebSearchEnabled;
    final hasSearchFeature = isKbEnabled || isWebSearch;

    final assistantMessageId = const Uuid().v4();
    final assistantPlaceholder = ChatMessageModel(
      id: assistantMessageId,
      sessionId: state.activeSessionId ?? '',
      role: 'assistant',
      content: '',
      model: state.selectedModel,
      status: MessageStatus.streaming,
      createdAt: DateTime.now(),
      searchStatus: hasSearchFeature ? 'searching' : null,
      isKnowledgeBaseEnabled: isKbEnabled,
      isWebSearchEnabled: isWebSearch,
    );

    final isOnline = _ref.read(connectivityProvider).isOnline;
    if (!isOnline) {
      final offlineUserMsg = userMessage.copyWith(status: MessageStatus.failedOffline);
      final updatedMsgs = [...state.messages, offlineUserMsg];
      state = state.copyWith(
        messages: updatedMsgs,
        pendingAttachments: [],
        isGenerating: false,
        errorMessage: '处于离线模式，消息已暂存至待发队列',
      );
      await _hiveStorage.enqueueOfflineMessage(offlineUserMsg, userId: _currentUserId);
      if (state.activeSessionId != null) {
        await _hiveStorage.saveMessages(
          state.activeSessionId!,
          updatedMsgs,
          userId: _currentUserId,
        );
      }
      return;
    }

    state = state.copyWith(
      messages: [...state.messages, userMessage, assistantPlaceholder],
      pendingAttachments: [],
      isGenerating: true,
      errorMessage: null,
    );

    _cancelToken = CancelToken();
    final stopwatch = Stopwatch()..start();
    final contentBuffer = StringBuffer();
    final reasoningBuffer = StringBuffer();
    final currentToolCalls = <ToolExecutionRecordModel>[];
    final currentTimeline = <SwarmTimelineEventModel>[];
    final currentSteers = <SteerInterventionModel>[];
    String? latestFinishReason;
    String? currentTraceId;
    int? currentDurationMs;
    int? currentTotalTokens;
    String? currentSearchStatus =
        (state.isWebSearchEnabled || state.selectedKnowledgeBaseIds.isNotEmpty)
            ? 'searching'
            : null;
    List<SearchSourceModel>? currentSources;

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
          return msg.copyWith(
            content: contentBuffer.toString(),
            reasoningContent:
                reasoningBuffer.isNotEmpty ? reasoningBuffer.toString() : null,
            reasoningDurationSeconds: stopwatch.elapsed.inSeconds,
            status: latestFinishReason != null
                ? MessageStatus.done
                : MessageStatus.streaming,
            searchStatus: currentSearchStatus,
            sources: currentSources ?? msg.sources,
            toolCalls: List<ToolExecutionRecordModel>.from(currentToolCalls),
            agentTimeline: List<SwarmTimelineEventModel>.from(currentTimeline),
            steers: List<SteerInterventionModel>.from(currentSteers),
            traceId: currentTraceId ?? msg.traceId,
            durationMs: currentDurationMs ?? msg.durationMs,
            totalTokens: currentTotalTokens ?? msg.totalTokens,
            isKnowledgeBaseEnabled: isKbEnabled,
            isWebSearchEnabled: isWebSearch,
          );
        }
        return msg;
      }).toList();

      state = state.copyWith(messages: updatedMessages);
    }

    try {
      final stream = await _repository.sendStreamMessage(
        message: fullMessage,
        model: state.selectedModel,
        clientRequestId: clientRequestId,
        sessionId: state.activeSessionId,
        fileIds: fileIds,
        webSearch: state.isWebSearchEnabled,
        enabledTools: state.enabledTools,
        knowledgeBaseIds: state.selectedKnowledgeBaseIds,
        workflowId: state.selectedWorkflowId,
        roleId: state.selectedRoleId,
        cancelToken: _cancelToken,
      );

      _streamSubscription = stream.listen(
        (chunk) {
          bool structuralChanged = false;

          if (chunk.traceId != null && chunk.traceId!.isNotEmpty) {
            currentTraceId = chunk.traceId;
          }

          if (chunk.finishReason != null) {
            latestFinishReason = chunk.finishReason;
            structuralChanged = true;
          }

          if (chunk.type == 'agent_timeline_event' && chunk.rawTimelineEvent != null) {
            try {
              final evt = SwarmTimelineEventModel.fromJson(chunk.rawTimelineEvent!);
              final idx = currentTimeline.indexWhere((e) => e.id == evt.id);
              if (idx != -1) {
                currentTimeline[idx] = evt;
              } else {
                currentTimeline.add(evt);
              }
              structuralChanged = true;
            } catch (_) {}
          }

          if (chunk.rawAgentTimeline != null && chunk.rawAgentTimeline!.isNotEmpty) {
            try {
              currentTimeline
                ..clear()
                ..addAll(chunk.rawAgentTimeline!.map(SwarmTimelineEventModel.fromJson));
              structuralChanged = true;
            } catch (_) {}
          }

          if (chunk.type == 'steer_applied' && chunk.rawSteer != null) {
            try {
              final steer = SteerInterventionModel.fromJson(chunk.rawSteer!);
              final idx = currentSteers.indexWhere((s) => s.id == steer.id);
              if (idx != -1) {
                currentSteers[idx] = steer;
              } else {
                currentSteers.add(steer);
              }
              structuralChanged = true;
            } catch (_) {}
          }

          if (chunk.durationMs != null) {
            currentDurationMs = chunk.durationMs;
          }

          if (chunk.rawUsage != null) {
            currentTotalTokens =
                (chunk.rawUsage!['totalTokens'] as num?)?.toInt() ?? currentTotalTokens;
          }

          if (chunk.type == 'search_start') {
            currentSearchStatus = 'searching';
            structuralChanged = true;
          } else if (chunk.type == 'search_sources' || (chunk.type == 'done' && chunk.rawSources != null)) {
            if (chunk.rawSources != null && chunk.rawSources!.isNotEmpty) {
              currentSources = chunk.rawSources!
                  .map((s) => SearchSourceModel.fromJson(s))
                  .toList();
            }
            currentSearchStatus = 'done';
            structuralChanged = true;
          }

          if ((chunk.type == 'tool_call_start' ||
                  chunk.type == 'tool_call_result' ||
                  chunk.type == 'tool_result' ||
                  chunk.type == 'tool_approval_required') &&
              chunk.rawTool != null) {
            try {
              final incoming = ToolExecutionRecordModel.fromJson(chunk.rawTool!);
              final existingIndex = currentToolCalls.indexWhere(
                (t) =>
                    t.id == incoming.id ||
                    (t.name == incoming.name && t.isCalling),
              );
              if (existingIndex != -1) {
                final prev = currentToolCalls[existingIndex];
                currentToolCalls[existingIndex] = incoming.copyWith(
                  approvalId: incoming.approvalId ?? prev.approvalId,
                  riskLevel: incoming.riskLevel ?? prev.riskLevel,
                  riskReason: incoming.riskReason ?? prev.riskReason,
                );
              } else {
                currentToolCalls.add(incoming);
              }
              structuralChanged = true;
            } catch (_) {}
          }

          if (chunk.rawToolCalls != null && chunk.rawToolCalls!.isNotEmpty) {
            try {
              for (final raw in chunk.rawToolCalls!) {
                final toolRecord = ToolExecutionRecordModel.fromJson(raw);
                final existingIndex =
                    currentToolCalls.indexWhere((t) => t.id == toolRecord.id);
                if (existingIndex != -1) {
                  currentToolCalls[existingIndex] = toolRecord;
                } else {
                  currentToolCalls.add(toolRecord);
                }
              }
              structuralChanged = true;
            } catch (_) {}
          }

          if (chunk.sessionId != null && state.activeSessionId == null) {
            state = state.copyWith(activeSessionId: chunk.sessionId);
          }

          if (chunk.error != null && chunk.error!.isNotEmpty) {
            commitStreamingSnapshot(forceImmediate: true);
            _handleStreamError(assistantMessageId, chunk.error!);
            return;
          }

          if (chunk.reasoningDelta != null) {
            reasoningBuffer.write(chunk.reasoningDelta);
          }

          if (chunk.delta != null) {
            contentBuffer.write(chunk.delta);
            if (currentSources == null || currentSources!.isEmpty) {
              currentSearchStatus = null;
            }
          }

          commitStreamingSnapshot(forceImmediate: structuralChanged);
        },
        onDone: () {
          commitStreamingSnapshot(forceImmediate: true);
          stopwatch.stop();
          _finalizeStreaming(assistantMessageId);
        },
        onError: (err) {
          commitStreamingSnapshot(forceImmediate: true);
          stopwatch.stop();
          if (err is DioException && CancelToken.isCancel(err)) {
            _finalizeStreaming(assistantMessageId);
          } else {
            _handleStreamError(assistantMessageId, err.toString());
          }
        },
      );
    } catch (e) {
      stopwatch.stop();
      _handleStreamError(assistantMessageId, e.toString().replaceAll('Exception: ', ''));
    }
  }

  /// 提交高危工具 HITL 审批裁决并乐观刷新本地卡片状态
  Future<void> decideToolApproval({
    required String approvalId,
    required bool approved,
    String? reason,
  }) async {
    final decision = approved ? 'approved' : 'rejected';
    try {
      await _repository.decideToolApproval(
        approvalId: approvalId,
        decision: decision,
        reason: reason,
      );
      if (_disposed || !mounted) return;

      final nextMessages = state.messages.map((msg) {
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

      state = state.copyWith(messages: nextMessages);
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
    if (trimmed.isEmpty || !state.isGenerating || sessionId == null || sessionId.isEmpty) {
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
          errorMessage: '发送即时干预失败: ${e.toString().replaceAll('Exception: ', '')}',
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

  void _finalizeStreaming(String assistantMessageId) {
    _cancelStreamFlushTimer();
    state = state.copyWith(
      isGenerating: false,
      creditsRemaining: state.creditsRemaining - ApiConstants.chatMessageCost,
      messages: state.messages.map((msg) {
        if (msg.id == assistantMessageId) {
          return msg.copyWith(
            status: MessageStatus.done,
            searchStatus: msg.sources.isNotEmpty ? 'done' : null,
          );
        }
        return msg;
      }).toList(),
    );
    if (state.activeSessionId != null) {
      _hiveStorage.saveMessages(
        state.activeSessionId!,
        state.messages,
        userId: _currentUserId,
      );
    }
  }

  void _handleStreamError(String assistantMessageId, String error) {
    _cancelStreamFlushTimer();
    state = state.copyWith(
      isGenerating: false,
      messages: state.messages.map((msg) {
        if (msg.id == assistantMessageId) {
          return msg.copyWith(
            status: MessageStatus.error,
            errorMessage: error,
          );
        }
        return msg;
      }).toList(),
    );
    if (state.activeSessionId != null) {
      _hiveStorage.saveMessages(
        state.activeSessionId!,
        state.messages,
        userId: _currentUserId,
      );
    }
  }

  /// 手动重发离线暂存消息
  Future<void> retryMessage(String messageId) async {
    final matches = state.messages.where((m) => m.id == messageId);
    if (matches.isEmpty) return;
    final target = matches.first;

    // 从当前用户的离线队列与消息列表中清除该消息
    await _hiveStorage.dequeueOfflineMessage(messageId, userId: _currentUserId);
    state = state.copyWith(
      messages: state.messages.where((m) => m.id != messageId).toList(),
    );

    // 重新发起发送
    await sendMessage(target.content);
  }

  /// 网络恢复时自动冲刷当前用户的离线待发队列
  Future<void> flushOfflineQueue() async {
    if (_disposed || !mounted || _currentUserId == null) return;
    final queue = _hiveStorage.getOfflineQueue(userId: _currentUserId);
    if (queue.isEmpty || state.isGenerating) return;

    for (final offlineMsg in queue) {
      if (offlineMsg.sessionId == state.activeSessionId) {
        await _hiveStorage.dequeueOfflineMessage(offlineMsg.id, userId: _currentUserId);
        state = state.copyWith(
          messages: state.messages.where((m) => m.id != offlineMsg.id).toList(),
        );
        await sendMessage(offlineMsg.content);
        break; // 保持串行单次流式发送
      }
    }
  }

  Future<void> deleteSession(String sessionId) async {
    await _repository.deleteSession(sessionId, userId: _currentUserId);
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

