import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/stitch_tokens.dart';
import '../../../shared/widgets/glass_card.dart';
import '../domain/code_control_models.dart';
import '../providers/code_control_provider.dart';
import 'widgets/im_pairing_sheet.dart';
import 'widgets/remote_approval_card.dart';

/// ERJ Code 远程编码控制面总览页（Stitch Deep Tech Glass）
class CodeControlHubPage extends ConsumerStatefulWidget {
  const CodeControlHubPage({super.key});

  @override
  ConsumerState<CodeControlHubPage> createState() => _CodeControlHubPageState();
}

class _CodeControlHubPageState extends ConsumerState<CodeControlHubPage> {
  String _selectedFilter = 'all';
  late final CodeControlNotifier _controlNotifier;

  @override
  void initState() {
    super.initState();
    _controlNotifier = ref.read(codeControlProvider.notifier);
    Future.microtask(() {
      if (!mounted) return;
      _controlNotifier.refreshOverview();
      _controlNotifier.acquireLiveStream();
    });
  }

  @override
  void dispose() {
    _controlNotifier.releaseLiveStream();
    super.dispose();
  }

  void _openPairingSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: StitchTokens.surfaceContainerLowest,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(StitchTokens.radius2Xl),
        ),
      ),
      builder: (_) => const ImPairingSheet(),
    );
  }

  Future<void> _handleDecision(
    String approvalId,
    String decision, {
    String? note,
  }) async {
    final err = await ref.read(codeControlProvider.notifier).decideApproval(
          approvalId: approvalId,
          decision: decision,
          note: note,
        );
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          err ?? (decision == 'approved' ? '已批准并下发至桌面端' : '裁决已下发至桌面端'),
        ),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  List<RemoteCodingSessionModel> _filterSessions(
    List<RemoteCodingSessionModel> sessions,
  ) {
    if (_selectedFilter == 'running') {
      return sessions.where((s) => s.status == 'running').toList();
    }
    if (_selectedFilter == 'awaiting') {
      return sessions.where((s) => s.isAwaitingApproval).toList();
    }
    if (_selectedFilter == 'ended') {
      return sessions.where((s) => !s.isActive).toList();
    }
    return sessions;
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(codeControlProvider);
    final filtered = _filterSessions(state.sessions);

    return Scaffold(
      backgroundColor: StitchTokens.background,
      appBar: AppBar(
        backgroundColor: StitchTokens.surfaceContainerLowest,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        title: const Text(
          'ERJ Code 远程控制面',
          style: TextStyle(
            fontSize: 16.5,
            fontWeight: FontWeight.w700,
            color: StitchTokens.onSurface,
          ),
        ),
        actions: [
          IconButton(
            tooltip: 'IM 渠道授权配对',
            onPressed: _openPairingSheet,
            icon: const Icon(
              Icons.phonelink_lock_rounded,
              color: StitchTokens.primary,
            ),
          ),
          IconButton(
            tooltip: '刷新状态',
            onPressed: () =>
                ref.read(codeControlProvider.notifier).refreshOverview(),
            icon: const Icon(
              Icons.refresh_rounded,
              color: StitchTokens.onSurface,
            ),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () =>
            ref.read(codeControlProvider.notifier).refreshOverview(),
        child: ListView(
          padding: const EdgeInsets.all(16.0),
          children: [
            _buildAsymmetricHero(state),
            const SizedBox(height: 14.0),
            if (state.errorMessage != null) ...[
              Container(
                padding: const EdgeInsets.all(12.0),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                  border: Border.all(color: const Color(0xFFFCA5A5)),
                ),
                child: Text(
                  state.errorMessage!,
                  style: const TextStyle(
                    fontSize: 12.5,
                    color: Color(0xFF991B1B),
                  ),
                ),
              ),
              const SizedBox(height: 14.0),
            ],
            if (state.loading && !state.hasLoaded)
              _buildSkeletonList()
            else ...[
              if (state.pendingApprovals.isNotEmpty) ...[
                _buildSectionHeader(
                  '待人工裁决队列',
                  '${state.pendingApprovals.length}',
                  const Color(0xFFB45309),
                ),
                const SizedBox(height: 10.0),
                ...state.pendingApprovals.map(
                  (item) => Padding(
                    padding: const EdgeInsets.only(bottom: 12.0),
                    child: RemoteApprovalCard(
                      approval: item,
                      isSubmitting: state.submittingIds.contains(item.id),
                      onApprove: () => _handleDecision(item.id, 'approved'),
                      onReject: () => _handleDecision(item.id, 'rejected'),
                      onRequestPlanRevision: item.isPlan
                          ? (note) => _handleDecision(
                                item.id,
                                'revise_requested',
                                note: note,
                              )
                          : null,
                    ),
                  ),
                ),
                const SizedBox(height: 6.0),
              ],
              _buildFilterChips(),
              const SizedBox(height: 10.0),
              if (filtered.isEmpty)
                _buildEmptyCard()
              else
                ...filtered.map(_buildSessionCard),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildAsymmetricHero(CodeControlState state) {
    final primaryDevice =
        state.devices.isNotEmpty ? state.devices.first : null;
    final online = primaryDevice?.isOnline == true;

    return GlassCard(
      padding: const EdgeInsets.all(14.0),
      child: Row(
        children: [
          Expanded(
            flex: 6,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      width: 8.0,
                      height: 8.0,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: online
                            ? StitchTokens.playbackEmerald
                            : StitchTokens.outline,
                      ),
                    ),
                    const SizedBox(width: 6.0),
                    Flexible(
                      child: Text(
                        primaryDevice?.deviceName ?? '暂无在线工作站',
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 14.5,
                          fontWeight: FontWeight.w700,
                          color: StitchTokens.onSurface,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4.0),
                Text(
                  primaryDevice?.activeWorkspace ??
                      '支持 IM 绑定：/code bind <配对码>',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 11.0,
                    color: StitchTokens.onSurfaceVariant,
                  ),
                ),
                const SizedBox(height: 6.0),
                Text(
                  state.streamConnected
                      ? '实时通道已连接'
                      : (state.pollingActive ? '周期静默同步中' : '按需刷新模式'),
                  style: TextStyle(
                    fontSize: 11.0,
                    fontWeight: FontWeight.w600,
                    color: (state.streamConnected || state.pollingActive)
                        ? StitchTokens.playbackEmerald
                        : StitchTokens.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
          Container(
            width: 1.0,
            height: 52.0,
            margin: const EdgeInsets.symmetric(horizontal: 12.0),
            color: const Color(0xFFE2E8F0),
          ),
          Expanded(
            flex: 4,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _buildHeroMetric(
                  '活跃会话',
                  '${state.runningSessionCount}',
                  StitchTokens.primary,
                ),
                const SizedBox(height: 6.0),
                _buildHeroMetric(
                  '待批阻塞',
                  '${state.pendingApprovalCount}',
                  state.pendingApprovalCount > 0
                      ? const Color(0xFFB45309)
                      : StitchTokens.onSurfaceVariant,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildHeroMetric(String label, String value, Color color) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: const TextStyle(
            fontSize: 11.5,
            color: StitchTokens.onSurfaceVariant,
          ),
        ),
        Text(
          value,
          style: TextStyle(
            fontFamily: 'monospace',
            fontSize: 15.0,
            fontWeight: FontWeight.w700,
            color: color,
            fontFeatures: const [FontFeature.tabularFigures()],
          ),
        ),
      ],
    );
  }

  Widget _buildSectionHeader(String title, String badge, Color accent) {
    return Row(
      children: [
        Text(
          title,
          style: const TextStyle(
            fontSize: 14.0,
            fontWeight: FontWeight.w700,
            color: StitchTokens.onSurface,
          ),
        ),
        const SizedBox(width: 8.0),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 7.0, vertical: 1.5),
          decoration: BoxDecoration(
            color: accent.withValues(alpha: 0.12),
            borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
          ),
          child: Text(
            badge,
            style: TextStyle(
              fontFamily: 'monospace',
              fontSize: 11.0,
              fontWeight: FontWeight.w700,
              color: accent,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildFilterChips() {
    const items = [
      (key: 'all', label: '全部'),
      (key: 'running', label: '运行中'),
      (key: 'awaiting', label: '待审批'),
      (key: 'ended', label: '已结束'),
    ];
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: items.map((item) {
          final active = _selectedFilter == item.key;
          return Padding(
            padding: const EdgeInsets.only(right: 8.0),
            child: ChoiceChip(
              label: Text(item.label),
              selected: active,
              onSelected: (_) => setState(() => _selectedFilter = item.key),
              selectedColor: const Color(0xFFEFF6FF),
              backgroundColor: StitchTokens.surfaceContainerLowest,
              side: BorderSide(
                color: active ? StitchTokens.primary : const Color(0xFFE2E8F0),
              ),
              labelStyle: TextStyle(
                fontSize: 12.0,
                fontWeight: active ? FontWeight.w600 : FontWeight.w500,
                color: active
                    ? StitchTokens.primary
                    : StitchTokens.onSurfaceVariant,
              ),
            ),
          );
        }).toList(),
      ),
    );
  }

  Widget _buildSessionCard(RemoteCodingSessionModel session) {
    final statusColor = session.isAwaitingApproval
        ? const Color(0xFFB45309)
        : session.status == 'running'
            ? StitchTokens.primary
            : session.status == 'error'
                ? StitchTokens.crimsonStop
                : StitchTokens.playbackEmerald;

    return Padding(
      padding: const EdgeInsets.only(bottom: 10.0),
      child: GlassCard(
        onTap: () => context.push('/code-control/sessions/${session.id}'),
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(
                  '#${session.shortCode}',
                  style: const TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: StitchTokens.primary,
                    fontFeatures: [FontFeature.tabularFigures()],
                  ),
                ),
                const SizedBox(width: 8.0),
                if (session.isSshRemote)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6.0,
                      vertical: 1.5,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF1F5F9),
                      borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
                    ),
                    child: const Text(
                      'SSH',
                      style: TextStyle(
                        fontFamily: 'monospace',
                        fontSize: 10.0,
                        fontWeight: FontWeight.w600,
                        color: StitchTokens.onSurfaceVariant,
                      ),
                    ),
                  ),
                const Spacer(),
                Text(
                  _statusLabel(session.status),
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: statusColor,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6.0),
            Text(
              session.title,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 14.0,
                fontWeight: FontWeight.w700,
                color: StitchTokens.onSurface,
              ),
            ),
            const SizedBox(height: 6.0),
            Row(
              children: [
                Expanded(
                  child: Text(
                    '${session.projectName.isNotEmpty ? session.projectName : '默认工作区'} · ${session.mode.toUpperCase()} · Step ${session.currentStep}',
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 11.0,
                      color: StitchTokens.onSurfaceVariant,
                      fontFeatures: [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
                if (session.changedFiles.isNotEmpty)
                  Text(
                    '+${session.totalAdditions} -${session.totalDeletions}',
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 11.0,
                      fontWeight: FontWeight.w600,
                      color: StitchTokens.playbackEmerald,
                      fontFeatures: [FontFeature.tabularFigures()],
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSkeletonList() {
    return Column(
      children: List.generate(
        3,
        (_) => Container(
          height: 92.0,
          margin: const EdgeInsets.only(bottom: 10.0),
          decoration: BoxDecoration(
            color: StitchTokens.surfaceContainerLow,
            borderRadius: BorderRadius.circular(StitchTokens.radiusXl),
          ),
        ),
      ),
    );
  }

  Widget _buildEmptyCard() {
    return GlassCard(
      padding: const EdgeInsets.all(20.0),
      child: Column(
        children: [
          const Icon(
            Icons.terminal_rounded,
            size: 32.0,
            color: StitchTokens.outline,
          ),
          const SizedBox(height: 10.0),
          const Text(
            '当前没有匹配的远程编码任务',
            style: TextStyle(
              fontSize: 14.0,
              fontWeight: FontWeight.w700,
              color: StitchTokens.onSurface,
            ),
          ),
          const SizedBox(height: 6.0),
          const Text(
            '在桌面端 ERJ Code 连接控制面后，活跃任务、终端日志与高危审批将在此实时同步。你也可以点击右上角配对图标绑定 IM 机器人接收推送。',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 12.0,
              color: StitchTokens.onSurfaceVariant,
              height: 1.5,
            ),
          ),
        ],
      ),
    );
  }

  String _statusLabel(String status) {
    switch (status) {
      case 'running':
        return '运行中';
      case 'awaiting_tool_approval':
        return '待审批工具';
      case 'awaiting_plan_approval':
        return '待审批蓝图';
      case 'done':
        return '已完成';
      case 'stopped':
        return '已中止';
      case 'error':
        return '异常';
      default:
        return '空闲';
    }
  }
}
