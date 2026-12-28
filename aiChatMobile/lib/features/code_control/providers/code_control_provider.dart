import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/providers/auth_provider.dart';
import '../data/code_control_repository.dart';
import '../domain/code_control_models.dart';

class CodeControlState {
  final bool loading;
  final bool hasLoaded;
  final bool streamConnected;
  final bool pollingActive;
  final String? errorMessage;
  final List<RemoteDeviceModel> devices;
  final List<RemoteCodingSessionModel> sessions;
  final List<RemoteApprovalModel> pendingApprovals;
  final List<RemoteImTargetModel> imTargets;
  final Set<String> submittingIds;
  final ImPairCodeResult? activePairCode;
  final bool generatingPairCode;

  const CodeControlState({
    this.loading = false,
    this.hasLoaded = false,
    this.streamConnected = false,
    this.pollingActive = false,
    this.errorMessage,
    this.devices = const [],
    this.sessions = const [],
    this.pendingApprovals = const [],
    this.imTargets = const [],
    this.submittingIds = const {},
    this.activePairCode,
    this.generatingPairCode = false,
  });

  int get onlineDeviceCount => devices.where((d) => d.isOnline).length;
  int get runningSessionCount => sessions.where((s) => s.isActive).length;
  int get pendingApprovalCount => pendingApprovals.length;

  CodeControlState copyWith({
    bool? loading,
    bool? hasLoaded,
    bool? streamConnected,
    bool? pollingActive,
    String? errorMessage,
    bool clearError = false,
    List<RemoteDeviceModel>? devices,
    List<RemoteCodingSessionModel>? sessions,
    List<RemoteApprovalModel>? pendingApprovals,
    List<RemoteImTargetModel>? imTargets,
    Set<String>? submittingIds,
    ImPairCodeResult? activePairCode,
    bool clearPairCode = false,
    bool? generatingPairCode,
  }) {
    return CodeControlState(
      loading: loading ?? this.loading,
      hasLoaded: hasLoaded ?? this.hasLoaded,
      streamConnected: streamConnected ?? this.streamConnected,
      pollingActive: pollingActive ?? this.pollingActive,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      devices: devices ?? this.devices,
      sessions: sessions ?? this.sessions,
      pendingApprovals: pendingApprovals ?? this.pendingApprovals,
      imTargets: imTargets ?? this.imTargets,
      submittingIds: submittingIds ?? this.submittingIds,
      activePairCode:
          clearPairCode ? null : (activePairCode ?? this.activePairCode),
      generatingPairCode: generatingPairCode ?? this.generatingPairCode,
    );
  }
}

/// 纯函数归约器：将控制面 SSE 帧增量合并入本地不可变状态
CodeControlState applyCodeControlSseEvent(
  CodeControlState state,
  Map<String, dynamic> event,
) {
  final type = event['type']?.toString();
  final data = event['data'];
  if (type == 'snapshot' && data is Map<String, dynamic>) {
    final overview = CodeControlOverviewModel.fromJson(data);
    return state.copyWith(
      loading: false,
      hasLoaded: true,
      clearError: true,
      devices: overview.devices,
      sessions: overview.sessions,
      pendingApprovals: overview.pendingApprovals,
      imTargets: overview.imTargets,
    );
  }

  if (type == 'device_updated' && data is Map<String, dynamic>) {
    final updated = RemoteDeviceModel.fromJson(data);
    final nextDevices = [
      updated,
      ...state.devices.where((d) => d.id != updated.id),
    ];
    return state.copyWith(devices: nextDevices);
  }

  if (type == 'session_updated' && data is Map<String, dynamic>) {
    final updated = RemoteCodingSessionModel.fromJson(data);
    final nextSessions = [
      updated,
      ...state.sessions.where((s) => s.id != updated.id),
    ];
    return state.copyWith(sessions: nextSessions);
  }

  if (type == 'approval_updated' && data is Map<String, dynamic>) {
    final updated = RemoteApprovalModel.fromJson(data);
    final filtered =
        state.pendingApprovals.where((a) => a.id != updated.id).toList();
    if (updated.isPending) {
      filtered.add(updated);
    }
    return state.copyWith(pendingApprovals: filtered);
  }

  return state;
}

final codeControlRepositoryProvider = Provider<CodeControlRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return CodeControlRepository(client);
});

class CodeControlNotifier extends StateNotifier<CodeControlState> {
  final CodeControlRepository _repo;
  int _streamRefCount = 0;
  CancelToken? _streamCancelToken;
  StreamSubscription<Map<String, dynamic>>? _streamSub;
  Timer? _reconnectTimer;
  Timer? _fallbackPollTimer;
  bool _summaryRequested = false;
  bool _silentRefreshing = false;

  CodeControlNotifier(this._repo) : super(const CodeControlState());

  /// 聊天顶栏静默拉取一次摘要角标，避免在未打开控制台前建立长连接或干扰单测
  Future<void> ensureSummaryLoadedSilently() async {
    if (_summaryRequested || state.hasLoaded) return;
    _summaryRequested = true;
    try {
      final overview = await _repo.getOverview();
      if (!mounted) return;
      state = state.copyWith(
        hasLoaded: true,
        devices: overview.devices,
        sessions: overview.sessions,
        pendingApprovals: overview.pendingApprovals,
        imTargets: overview.imTargets,
      );
    } catch (_) {
      // 静默摘要拉取失败不打扰主对话流，进入监控台时将显式展示错误
    }
  }

  Future<void> refreshOverview() async {
    state = state.copyWith(loading: !state.hasLoaded, clearError: true);
    try {
      final overview = await _repo.getOverview();
      if (!mounted) return;
      state = state.copyWith(
        loading: false,
        hasLoaded: true,
        devices: overview.devices,
        sessions: overview.sessions,
        pendingApprovals: overview.pendingApprovals,
        imTargets: overview.imTargets,
      );
    } catch (e) {
      if (!mounted) return;
      state = state.copyWith(
        loading: false,
        hasLoaded: true,
        errorMessage: _formatError(e),
      );
    }
  }

  /// 深链直达会话详情页时同步单会话快照与待批队列，保证卡片渲染与全局角标一致
  void syncSessionDetail(CodeSessionDetailModel detail) {
    if (!mounted) return;
    final nextSessions = [
      detail.session,
      ...state.sessions.where((s) => s.id != detail.session.id),
    ];
    final otherApprovals = state.pendingApprovals
        .where((a) => a.sessionRecordId != detail.session.id)
        .toList();
    final sessionPending =
        detail.approvals.where((a) => a.isPending).toList();
    state = state.copyWith(
      sessions: nextSessions,
      pendingApprovals: [...otherApprovals, ...sessionPending],
    );
  }

  Future<void> _refreshSilently() async {
    if (!mounted || _silentRefreshing) return;
    _silentRefreshing = true;
    try {
      final overview = await _repo.getOverview();
      if (!mounted) return;
      state = state.copyWith(
        hasLoaded: true,
        clearError: true,
        devices: overview.devices,
        sessions: overview.sessions,
        pendingApprovals: overview.pendingApprovals,
        imTargets: overview.imTargets,
      );
    } catch (_) {
      // 周期静默刷新失败时不覆盖当前已加载快照
    } finally {
      _silentRefreshing = false;
    }
  }

  void _startFallbackPolling() {
    if (_streamRefCount <= 0 || !mounted) return;
    _fallbackPollTimer ??= Timer.periodic(
      const Duration(seconds: 5),
      (_) => _refreshSilently(),
    );
    if (!state.pollingActive || state.streamConnected) {
      state = state.copyWith(streamConnected: false, pollingActive: true);
    }
  }

  void _stopFallbackPolling() {
    _fallbackPollTimer?.cancel();
    _fallbackPollTimer = null;
  }

  void acquireLiveStream() {
    _streamRefCount++;
    if (_streamRefCount == 1) {
      _openEventStream();
    }
  }

  void releaseLiveStream() {
    if (_streamRefCount > 0) {
      _streamRefCount--;
    }
    if (_streamRefCount == 0) {
      _closeEventStream();
    }
  }

  Future<void> _openEventStream() async {
    _reconnectTimer?.cancel();
    _streamCancelToken?.cancel();

    // Flutter Web 的 XHR 适配器会缓冲长流直到 EOF，改用轻量周期静默同步避免悬挂连接
    if (kIsWeb) {
      _startFallbackPolling();
      if (!state.hasLoaded) {
        unawaited(_refreshSilently());
      }
      return;
    }

    final cancelToken = CancelToken();
    _streamCancelToken = cancelToken;

    try {
      final stream = await _repo.connectEventStream(cancelToken: cancelToken);
      if (!mounted || cancelToken.isCancelled) return;
      _stopFallbackPolling();
      state = state.copyWith(
        streamConnected: true,
        pollingActive: false,
        clearError: true,
      );

      _streamSub = stream.listen(
        (event) {
          if (!mounted) return;
          state = applyCodeControlSseEvent(state, event);
        },
        onError: (_) {
          if (!mounted || cancelToken.isCancelled) return;
          _startFallbackPolling();
          _scheduleReconnect();
        },
        onDone: () {
          if (!mounted || cancelToken.isCancelled) return;
          _startFallbackPolling();
          _scheduleReconnect();
        },
      );
    } catch (_) {
      if (!mounted || cancelToken.isCancelled) return;
      _startFallbackPolling();
      _scheduleReconnect();
    }
  }

  void _scheduleReconnect() {
    if (_streamRefCount <= 0 || !mounted) return;
    _reconnectTimer?.cancel();
    _reconnectTimer = Timer(const Duration(seconds: 4), () {
      if (_streamRefCount > 0 && mounted) {
        _openEventStream();
      }
    });
  }

  void _closeEventStream() {
    _stopFallbackPolling();
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _streamSub?.cancel();
    _streamSub = null;
    _streamCancelToken?.cancel();
    _streamCancelToken = null;
    if (mounted && (state.streamConnected || state.pollingActive)) {
      state = state.copyWith(streamConnected: false, pollingActive: false);
    }
  }

  Future<String?> decideApproval({
    required String approvalId,
    required String decision,
    String? note,
  }) async {
    if (state.submittingIds.contains(approvalId)) return null;
    state = state.copyWith(submittingIds: {...state.submittingIds, approvalId});
    try {
      final updated = await _repo.decideApproval(
        approvalId: approvalId,
        decision: decision,
        note: note,
      );
      if (!mounted) return null;
      state = state.copyWith(
        pendingApprovals:
            state.pendingApprovals.where((a) => a.id != updated.id).toList(),
        submittingIds: {...state.submittingIds}..remove(approvalId),
      );
      return null;
    } catch (e) {
      if (!mounted) return _formatError(e);
      state = state.copyWith(
        submittingIds: {...state.submittingIds}..remove(approvalId),
      );
      return _formatError(e);
    }
  }

  Future<String?> steerSession(String sessionId, String message) async {
    final key = 'steer:$sessionId';
    if (state.submittingIds.contains(key)) return null;
    state = state.copyWith(submittingIds: {...state.submittingIds, key});
    try {
      await _repo.steerSession(sessionId: sessionId, message: message);
      if (!mounted) return null;
      state = state.copyWith(
        submittingIds: {...state.submittingIds}..remove(key),
      );
      return null;
    } catch (e) {
      if (!mounted) return _formatError(e);
      state = state.copyWith(
        submittingIds: {...state.submittingIds}..remove(key),
      );
      return _formatError(e);
    }
  }

  Future<String?> stopSession(String sessionId) async {
    final key = 'stop:$sessionId';
    if (state.submittingIds.contains(key)) return null;
    state = state.copyWith(submittingIds: {...state.submittingIds, key});
    try {
      await _repo.stopSession(sessionId);
      if (!mounted) return null;
      state = state.copyWith(
        submittingIds: {...state.submittingIds}..remove(key),
      );
      return null;
    } catch (e) {
      if (!mounted) return _formatError(e);
      state = state.copyWith(
        submittingIds: {...state.submittingIds}..remove(key),
      );
      return _formatError(e);
    }
  }

  Future<String?> generateImPairCode() async {
    if (state.generatingPairCode) return null;
    state = state.copyWith(generatingPairCode: true);
    try {
      final result = await _repo.generateImPairCode();
      if (!mounted) return null;
      state = state.copyWith(
        activePairCode: result,
        generatingPairCode: false,
      );
      return null;
    } catch (e) {
      if (!mounted) return _formatError(e);
      state = state.copyWith(generatingPairCode: false);
      return _formatError(e);
    }
  }

  Future<String?> toggleImTarget(String targetId, bool enabled) async {
    try {
      final updated = await _repo.updateImTarget(
        targetId: targetId,
        isEnabled: enabled,
      );
      if (!mounted) return null;
      state = state.copyWith(
        imTargets: state.imTargets
            .map((t) => t.id == updated.id ? updated : t)
            .toList(),
      );
      return null;
    } catch (e) {
      return _formatError(e);
    }
  }

  Future<String?> deleteImTarget(String targetId) async {
    try {
      await _repo.deleteImTarget(targetId);
      if (!mounted) return null;
      state = state.copyWith(
        imTargets: state.imTargets.where((t) => t.id != targetId).toList(),
      );
      return null;
    } catch (e) {
      return _formatError(e);
    }
  }

  String _formatError(Object error) {
    if (error is DioException) {
      final data = error.response?.data;
      if (data is Map<String, dynamic> && data['message'] != null) {
        return data['message'].toString();
      }
      return error.message ?? '网络请求失败';
    }
    return error.toString().replaceFirst('Exception: ', '');
  }

  @override
  void dispose() {
    _closeEventStream();
    super.dispose();
  }
}

final codeControlProvider =
    StateNotifierProvider<CodeControlNotifier, CodeControlState>((ref) {
  final repo = ref.watch(codeControlRepositoryProvider);
  return CodeControlNotifier(repo);
});
