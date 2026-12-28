import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/stitch_tokens.dart';
import '../../../shared/widgets/glass_card.dart';
import '../domain/code_control_models.dart';
import '../providers/code_control_provider.dart';
import 'widgets/remote_approval_card.dart';

/// 单个远程编码会话详情驾驶舱（含变更统计、终端尾部、实时 Steer 与中止）
class CodeSessionDetailPage extends ConsumerStatefulWidget {
  final String sessionId;

  const CodeSessionDetailPage({super.key, required this.sessionId});

  @override
  ConsumerState<CodeSessionDetailPage> createState() =>
      _CodeSessionDetailPageState();
}

class _CodeSessionDetailPageState extends ConsumerState<CodeSessionDetailPage> {
  final TextEditingController _steerController = TextEditingController();
  late final CodeControlNotifier _controlNotifier;
  bool _loading = true;
  String? _error;
  CodeSessionDetailModel? _detail;

  @override
  void initState() {
    super.initState();
    _controlNotifier = ref.read(codeControlProvider.notifier);
    Future.microtask(() {
      if (!mounted) return;
      _controlNotifier.acquireLiveStream();
      _loadDetail();
    });
  }

  @override
  void dispose() {
    _steerController.dispose();
    _controlNotifier.releaseLiveStream();
    super.dispose();
  }

  Future<void> _loadDetail() async {
    setState(() {
      _loading = _detail == null;
      _error = null;
    });
    try {
      final repo = ref.read(codeControlRepositoryProvider);
      final data = await repo.getSessionDetail(widget.sessionId);
      if (!mounted) return;
      _controlNotifier.syncSessionDetail(data);
      setState(() {
        _detail = data;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  Future<void> _handleSendSteer(RemoteCodingSessionModel session) async {
    final text = _steerController.text.trim();
    if (text.isEmpty) return;
    final err = await ref
        .read(codeControlProvider.notifier)
        .steerSession(session.id, text);
    if (!mounted) return;
    if (err == null) {
      _steerController.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('实时引导指令 (Steer) 已入队并推送至桌面端'),
          behavior: SnackBarBehavior.floating,
        ),
      );
      _loadDetail();
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('发送失败：$err')),
      );
    }
  }

  Future<void> _handleStop(RemoteCodingSessionModel session) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('中止远程编码任务'),
        content: Text('确认向 #${session.shortCode} 发送急停指令？'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: FilledButton.styleFrom(
              backgroundColor: StitchTokens.crimsonStop,
            ),
            child: const Text('确认中止'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    final err =
        await ref.read(codeControlProvider.notifier).stopSession(session.id);
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(err ?? '已向桌面端下发中止指令'),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final controlState = ref.watch(codeControlProvider);
    final liveSession = controlState.sessions
        .where((s) => s.id == widget.sessionId)
        .firstOrNull;
    final session = liveSession ?? _detail?.session;
    final globalPending = controlState.pendingApprovals
        .where((a) => a.sessionRecordId == widget.sessionId)
        .toList();
    final detailPending = (_detail?.approvals ?? const <RemoteApprovalModel>[])
        .where((a) => a.isPending)
        .toList();
    final pendingApprovals =
        globalPending.isNotEmpty || controlState.hasLoaded
            ? globalPending
            : detailPending;
    final canControl =
        session != null && session.isActive && session.isDeviceOnline;

    return Scaffold(
      backgroundColor: StitchTokens.background,
      appBar: AppBar(
        backgroundColor: StitchTokens.surfaceContainerLowest,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        title: Text(
          session != null ? '任务 #${session.shortCode}' : '会话详情',
          style: const TextStyle(
            fontSize: 16.5,
            fontWeight: FontWeight.w700,
            color: StitchTokens.onSurface,
          ),
        ),
        actions: [
          if (canControl)
            IconButton(
              tooltip: '中止任务',
              onPressed: () => _handleStop(session),
              icon: const Icon(
                Icons.stop_circle_outlined,
                color: StitchTokens.crimsonStop,
              ),
            ),
          IconButton(
            tooltip: '刷新详情',
            onPressed: _loadDetail,
            icon: const Icon(
              Icons.refresh_rounded,
              color: StitchTokens.onSurface,
            ),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator(strokeWidth: 2.2))
          : _error != null && session == null
              ? Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: StitchTokens.crimsonStop),
                  ),
                )
              : Column(
                  children: [
                    Expanded(
                      child: RefreshIndicator(
                        onRefresh: _loadDetail,
                        child: ListView(
                          padding: const EdgeInsets.all(16.0),
                          children: [
                            if (session != null) _buildMetaCard(session),
                            if (pendingApprovals.isNotEmpty) ...[
                              const SizedBox(height: 12.0),
                              ...pendingApprovals.map(
                                (appr) => Padding(
                                  padding: const EdgeInsets.only(bottom: 10.0),
                                  child: RemoteApprovalCard(
                                    approval: appr,
                                    isSubmitting: controlState.submittingIds
                                        .contains(appr.id),
                                    onApprove: () async {
                                      await ref
                                          .read(codeControlProvider.notifier)
                                          .decideApproval(
                                            approvalId: appr.id,
                                            decision: 'approved',
                                          );
                                      _loadDetail();
                                    },
                                    onReject: () async {
                                      await ref
                                          .read(codeControlProvider.notifier)
                                          .decideApproval(
                                            approvalId: appr.id,
                                            decision: 'rejected',
                                          );
                                      _loadDetail();
                                    },
                                    onRequestPlanRevision: appr.isPlan
                                        ? (note) async {
                                            await ref
                                                .read(
                                                  codeControlProvider.notifier,
                                                )
                                                .decideApproval(
                                                  approvalId: appr.id,
                                                  decision: 'revise_requested',
                                                  note: note,
                                                );
                                            _loadDetail();
                                          }
                                        : null,
                                  ),
                                ),
                              ),
                            ],
                            if (session != null &&
                                session.changedFiles.isNotEmpty) ...[
                              const SizedBox(height: 12.0),
                              _buildChangedFilesCard(session),
                            ],
                            if (session != null &&
                                session.backgroundTasks.isNotEmpty) ...[
                              const SizedBox(height: 12.0),
                              _buildBackgroundTasksCard(session),
                            ],
                            if (session != null &&
                                session.terminalTail.trim().isNotEmpty) ...[
                              const SizedBox(height: 12.0),
                              _buildTerminalCard(session.terminalTail),
                            ],
                          ],
                        ),
                      ),
                    ),
                    if (session != null)
                      _buildSteerBar(session, canControl, controlState),
                  ],
                ),
    );
  }

  Widget _buildMetaCard(RemoteCodingSessionModel session) {
    return GlassCard(
      padding: const EdgeInsets.all(14.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            session.title,
            style: const TextStyle(
              fontSize: 15.5,
              fontWeight: FontWeight.w700,
              color: StitchTokens.onSurface,
            ),
          ),
          const SizedBox(height: 8.0),
          Wrap(
            spacing: 8.0,
            runSpacing: 6.0,
            children: [
              _metaPill(session.isSshRemote ? 'SSH 远端' : '本地工作区'),
              _metaPill(session.mode.toUpperCase()),
              _metaPill('Step ${session.currentStep}'),
              if (session.modelId.isNotEmpty) _metaPill(session.modelId),
              _metaPill('${session.totalTokens} tok'),
            ],
          ),
          if (session.latestSummary.isNotEmpty) ...[
            const SizedBox(height: 10.0),
            Text(
              session.latestSummary,
              style: const TextStyle(
                fontSize: 12.5,
                color: StitchTokens.onSurfaceVariant,
                height: 1.45,
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _metaPill(String text) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8.0, vertical: 3.0),
      decoration: BoxDecoration(
        color: StitchTokens.surfaceContainerLow,
        borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
      ),
      child: Text(
        text,
        style: const TextStyle(
          fontFamily: 'monospace',
          fontSize: 11.0,
          color: StitchTokens.onSurfaceVariant,
          fontFeatures: [FontFeature.tabularFigures()],
        ),
      ),
    );
  }

  Widget _buildChangedFilesCard(RemoteCodingSessionModel session) {
    return GlassCard(
      padding: const EdgeInsets.all(14.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '变更文件 (${session.changedFiles.length})',
            style: const TextStyle(
              fontSize: 13.5,
              fontWeight: FontWeight.w700,
              color: StitchTokens.onSurface,
            ),
          ),
          const SizedBox(height: 8.0),
          ...session.changedFiles.map(
            (file) => Padding(
              padding: const EdgeInsets.only(bottom: 6.0),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      file.path,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontFamily: 'monospace',
                        fontSize: 11.5,
                        color: StitchTokens.onSurface,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8.0),
                  Text(
                    '+${file.additions}',
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 11.0,
                      fontWeight: FontWeight.w600,
                      color: StitchTokens.playbackEmerald,
                      fontFeatures: [FontFeature.tabularFigures()],
                    ),
                  ),
                  const SizedBox(width: 6.0),
                  Text(
                    '-${file.deletions}',
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 11.0,
                      fontWeight: FontWeight.w600,
                      color: StitchTokens.crimsonStop,
                      fontFeatures: [FontFeature.tabularFigures()],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBackgroundTasksCard(RemoteCodingSessionModel session) {
    return GlassCard(
      padding: const EdgeInsets.all(14.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            '后台运行进程',
            style: TextStyle(
              fontSize: 13.5,
              fontWeight: FontWeight.w700,
              color: StitchTokens.onSurface,
            ),
          ),
          const SizedBox(height: 8.0),
          ...session.backgroundTasks.map(
            (task) => Padding(
              padding: const EdgeInsets.only(bottom: 6.0),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      task.command,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontFamily: 'monospace',
                        fontSize: 11.5,
                        color: StitchTokens.onSurface,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8.0),
                  Text(
                    '${task.status} · ${(task.durationMs / 1000).toStringAsFixed(1)}s',
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 10.5,
                      color: StitchTokens.onSurfaceVariant,
                      fontFeatures: [FontFeature.tabularFigures()],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildTerminalCard(String tail) {
    return Container(
      padding: const EdgeInsets.all(12.0),
      decoration: BoxDecoration(
        color: StitchTokens.codeBg,
        borderRadius: BorderRadius.circular(StitchTokens.radiusXl),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            '终端尾部日志',
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
              color: Color(0xFF94A3B8),
            ),
          ),
          const SizedBox(height: 8.0),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Text(
              tail,
              style: const TextStyle(
                fontFamily: 'monospace',
                fontSize: 11.0,
                color: Color(0xFFE2E8F0),
                height: 1.45,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSteerBar(
    RemoteCodingSessionModel session,
    bool canControl,
    CodeControlState state,
  ) {
    final sending = state.submittingIds.contains('steer:${session.id}');
    return SafeArea(
      top: false,
      child: Container(
        padding: const EdgeInsets.fromLTRB(12.0, 8.0, 12.0, 10.0),
        decoration: BoxDecoration(
          color: StitchTokens.surfaceGlass,
          border: Border(
            top: BorderSide(color: const Color(0xFFE2E8F0)),
          ),
        ),
        child: Row(
          children: [
            Expanded(
              child: TextField(
                controller: _steerController,
                enabled: canControl && !sending,
                textInputAction: TextInputAction.send,
                onSubmitted: (_) => _handleSendSteer(session),
                decoration: InputDecoration(
                  hintText: canControl
                      ? '输入实时干预指令 (Steer) 引导桌面 Agent...'
                      : (session.isDeviceOnline
                          ? '该会话已结束，无法下发引导'
                          : '桌面工作站当前离线'),
                  filled: true,
                  fillColor: StitchTokens.surfaceContainerLow,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 12.0,
                    vertical: 10.0,
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                    borderSide: BorderSide.none,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8.0),
            SizedBox(
              width: 44.0,
              height: 44.0,
              child: FilledButton(
                onPressed:
                    canControl && !sending ? () => _handleSendSteer(session) : null,
                style: FilledButton.styleFrom(
                  backgroundColor: StitchTokens.primary,
                  padding: EdgeInsets.zero,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                  ),
                ),
                child: const Icon(Icons.send_rounded, size: 18.0),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
