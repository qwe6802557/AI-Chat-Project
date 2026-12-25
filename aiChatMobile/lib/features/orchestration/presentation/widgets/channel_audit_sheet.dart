import 'package:flutter/foundation.dart' show debugPrint, kDebugMode;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/channel_model.dart';
import '../../providers/orchestration_provider.dart';

/// IM 通道运行指标与外部联系人会话审计抽屉
class ChannelAuditSheet extends ConsumerStatefulWidget {
  final ChannelInstanceModel instance;

  const ChannelAuditSheet({
    super.key,
    required this.instance,
  });

  @override
  ConsumerState<ChannelAuditSheet> createState() => _ChannelAuditSheetState();
}

class _ChannelAuditSheetState extends ConsumerState<ChannelAuditSheet> {
  bool _loading = true;
  ChannelMetricsModel _metrics = const ChannelMetricsModel();
  List<ChannelAuditSessionModel> _sessions = const [];
  String? _selectedFromId;
  List<ChannelAuditMessageModel> _messages = const [];

  @override
  void initState() {
    super.initState();
    _loadAuditOverview();
  }

  Future<void> _loadAuditOverview() async {
    final id = widget.instance.id;
    if (id == null) return;
    setState(() => _loading = true);
    try {
      final repo = ref.read(orchestrationRepositoryProvider);
      final res = await Future.wait([
        repo.getInstanceMetrics(id),
        repo.getInstanceSessions(id),
      ]);
      if (!mounted) return;
      final metrics = res[0] as ChannelMetricsModel;
      final sessions = res[1] as List<ChannelAuditSessionModel>;
      setState(() {
        _metrics = metrics;
        _sessions = sessions;
        _loading = false;
      });
      if (sessions.isNotEmpty) {
        _loadMessages(sessions.first.fromId);
      }
    } catch (e) {
      if (kDebugMode) {
        debugPrint('[ChannelAuditSheet] 加载通道审计概览失败: $e');
      }
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadMessages(String fromId) async {
    final id = widget.instance.id;
    if (id == null) return;
    setState(() => _selectedFromId = fromId);
    try {
      final msgs = await ref
          .read(orchestrationRepositoryProvider)
          .getInstanceSessionMessages(id, fromId);
      if (mounted) setState(() => _messages = msgs);
    } catch (e) {
      if (kDebugMode) {
        debugPrint('[ChannelAuditSheet] 加载联系人 $fromId 审计消息失败: $e');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.of(context).size.height * 0.85,
      ),
      padding: const EdgeInsets.fromLTRB(16.0, 14.0, 16.0, 20.0),
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(StitchTokens.radius2Xl),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            '运行指标与审计 · ${widget.instance.displayName}',
            style: const TextStyle(
              fontSize: 15.5,
              fontWeight: FontWeight.w700,
              color: StitchTokens.onSurface,
            ),
          ),
          const SizedBox(height: 10.0),
          Row(
            children: [
              _AuditKpi('24h请求', '${_metrics.totalRequests}'),
              _AuditKpi(
                '成功率',
                '${_metrics.successRate.toStringAsFixed(0)}%',
              ),
              _AuditKpi('平均耗时', '${_metrics.avgLatencyMs}ms'),
            ],
          ),
          const SizedBox(height: 12.0),
          if (_loading)
            const Expanded(
              child: Center(child: CircularProgressIndicator(strokeWidth: 2.0)),
            )
          else if (_sessions.isEmpty)
            const Expanded(
              child: Center(
                child: Text(
                  '暂无外部联系人会话审计记录',
                  style: TextStyle(fontSize: 13.0, color: Color(0xFF94A3B8)),
                ),
              ),
            )
          else ...[
            SizedBox(
              height: 40.0,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _sessions.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8.0),
                itemBuilder: (context, idx) {
                  final s = _sessions[idx];
                  final selected = s.fromId == _selectedFromId;
                  return ChoiceChip(
                    label: Text(
                      s.senderName ?? s.fromId,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    selected: selected,
                    onSelected: (_) => _loadMessages(s.fromId),
                    selectedColor: const Color(0xFFEFF6FF),
                  );
                },
              ),
            ),
            const SizedBox(height: 10.0),
            Expanded(
              child: ListView.separated(
                itemCount: _messages.length,
                separatorBuilder: (_, __) => const SizedBox(height: 8.0),
                itemBuilder: (context, idx) {
                  final m = _messages[idx];
                  return Container(
                    padding: const EdgeInsets.all(10.0),
                    decoration: BoxDecoration(
                      color: m.isUser
                          ? const Color(0xFFEFF6FF)
                          : const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(10.0),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Text(
                              m.isUser ? '外部用户' : (m.senderName ?? '智能助理'),
                              style: TextStyle(
                                fontSize: 11.0,
                                fontWeight: FontWeight.w700,
                                color: m.isUser
                                    ? StitchTokens.primary
                                    : StitchTokens.playbackEmerald,
                              ),
                            ),
                            const Spacer(),
                            if (!m.isUser && m.costCredits > 0)
                              Text(
                                '-${m.costCredits} 积分',
                                style: const TextStyle(
                                  fontSize: 10.5,
                                  color: Color(0xFF64748B),
                                  fontFeatures: [FontFeature.tabularFigures()],
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 4.0),
                        Text(
                          m.content,
                          style: const TextStyle(
                            fontSize: 12.5,
                            color: StitchTokens.onSurface,
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _AuditKpi extends StatelessWidget {
  final String label;
  final String value;

  const _AuditKpi(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Container(
        margin: const EdgeInsets.only(right: 6.0),
        padding: const EdgeInsets.symmetric(horizontal: 10.0, vertical: 8.0),
        decoration: BoxDecoration(
          color: const Color(0xFFF8FAFC),
          borderRadius: BorderRadius.circular(10.0),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: const TextStyle(fontSize: 10.5, color: Color(0xFF64748B)),
            ),
            const SizedBox(height: 2.0),
            Text(
              value,
              style: const TextStyle(
                fontSize: 14.0,
                fontWeight: FontWeight.w700,
                color: StitchTokens.onSurface,
                fontFeatures: [FontFeature.tabularFigures()],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
