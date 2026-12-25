import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/channel_model.dart';
import '../../providers/orchestration_provider.dart';
import 'channel_audit_sheet.dart';
import 'channel_config_sheet.dart';

/// IM 通道实例卡片（含连接态切换、绑定元信息标签与抽屉入口）
class ChannelInstanceCard extends ConsumerStatefulWidget {
  final ChannelInstanceModel instance;

  const ChannelInstanceCard({
    super.key,
    required this.instance,
  });

  @override
  ConsumerState<ChannelInstanceCard> createState() =>
      _ChannelInstanceCardState();
}

class _ChannelInstanceCardState extends ConsumerState<ChannelInstanceCard> {
  bool _toggling = false;

  ({IconData icon, Color fg, Color bg}) _channelStyle(String type) {
    switch (type) {
      case 'wecom_bot':
        return (
          icon: Icons.business_center_outlined,
          fg: const Color(0xFF0D9488),
          bg: const Color(0xFFF0FDFA),
        );
      case 'feishu':
        return (
          icon: Icons.send_outlined,
          fg: const Color(0xFF059669),
          bg: const Color(0xFFECFDF5),
        );
      case 'dingtalk':
        return (
          icon: Icons.bolt_rounded,
          fg: const Color(0xFF2563EB),
          bg: const Color(0xFFEFF6FF),
        );
      case 'qq':
        return (
          icon: Icons.forum_outlined,
          fg: const Color(0xFF3B82F6),
          bg: const Color(0xFFEFF6FF),
        );
      default:
        return (
          icon: Icons.chat_bubble_outline_rounded,
          fg: const Color(0xFF10B981),
          bg: const Color(0xFFECFDF5),
        );
    }
  }

  Future<void> _handleToggle() async {
    final id = widget.instance.id;
    if (id == null) return;
    if (widget.instance.channelType == 'weixin' &&
        !widget.instance.isConnected) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('微信 iLink 扫码登录请在 Web 端「智能助理」弹窗完成')),
      );
      return;
    }

    setState(() => _toggling = true);
    try {
      await ref
          .read(orchestrationRepositoryProvider)
          .toggleInstance(id, !widget.instance.isConnected);
      ref.invalidate(channelInstancesProvider);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('操作失败: $e'),
            backgroundColor: StitchTokens.crimsonStop,
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _toggling = false);
    }
  }

  void _openConfigSheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (_) => ChannelConfigSheet(instance: widget.instance),
    );
  }

  void _openAuditSheet() {
    if (widget.instance.id == null) return;
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (_) => ChannelAuditSheet(instance: widget.instance),
    );
  }

  @override
  Widget build(BuildContext context) {
    final inst = widget.instance;
    final style = _channelStyle(inst.channelType);
    final workflows =
        ref.watch(publishedWorkflowsProvider).valueOrNull ?? const [];
    String? boundWorkflowName;
    if (inst.workflowId != null) {
      for (final wf in workflows) {
        if (wf.id == inst.workflowId) {
          boundWorkflowName = wf.name;
          break;
        }
      }
      boundWorkflowName ??= '已绑定工作流';
    }

    final statusColor = inst.isConnected
        ? StitchTokens.playbackEmerald
        : inst.isConnecting
            ? const Color(0xFFD97706)
            : const Color(0xFF94A3B8);
    final statusLabel = inst.isConnected
        ? '已连接'
        : inst.isConnecting
            ? '连接中'
            : '未连接';

    return Container(
      padding: const EdgeInsets.all(14.0),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14.0),
        border: Border.all(
          color: inst.isConnected
              ? const Color(0xFFA7F3D0)
              : const Color(0xFFE2E8F0),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 40.0,
                height: 40.0,
                decoration: BoxDecoration(
                  color: style.bg,
                  borderRadius: BorderRadius.circular(10.0),
                ),
                child: Icon(style.icon, size: 20.0, color: style.fg),
              ),
              const SizedBox(width: 12.0),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      inst.displayName,
                      style: const TextStyle(
                        fontSize: 14.5,
                        fontWeight: FontWeight.w700,
                        color: StitchTokens.onSurface,
                      ),
                    ),
                    const SizedBox(height: 3.0),
                    Row(
                      children: [
                        Container(
                          width: 7.0,
                          height: 7.0,
                          decoration: BoxDecoration(
                            color: statusColor,
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 5.0),
                        Text(
                          '$statusLabel · ${inst.channelLabel}',
                          style: const TextStyle(
                            fontSize: 11.5,
                            color: Color(0xFF64748B),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              FilledButton(
                onPressed: _toggling ? null : _handleToggle,
                style: FilledButton.styleFrom(
                  backgroundColor: inst.isConnected
                      ? const Color(0xFFFEF2F2)
                      : StitchTokens.primary,
                  foregroundColor: inst.isConnected
                      ? StitchTokens.crimsonStop
                      : Colors.white,
                  visualDensity: VisualDensity.compact,
                ),
                child: _toggling
                    ? const SizedBox(
                        width: 14.0,
                        height: 14.0,
                        child: CircularProgressIndicator(strokeWidth: 2.0),
                      )
                    : Text(inst.isConnected ? '断开' : '接入'),
              ),
            ],
          ),
          const SizedBox(height: 10.0),
          Wrap(
            spacing: 6.0,
            runSpacing: 6.0,
            children: [
              if (inst.roleName != null && inst.roleName!.isNotEmpty)
                _MetaTag(text: '角色: ${inst.roleName!}', isAccent: true),
              if (boundWorkflowName != null)
                _MetaTag(text: '工作流: $boundWorkflowName', isAccent: true),
              if (inst.boundModelId != null && inst.boundModelId!.isNotEmpty)
                _MetaTag(text: inst.boundModelId!),
            ],
          ),
          if (inst.lastError != null && inst.lastError!.trim().isNotEmpty) ...[
            const SizedBox(height: 8.0),
            Text(
              inst.lastError!,
              style: const TextStyle(
                fontSize: 11.5,
                color: StitchTokens.crimsonStop,
              ),
            ),
          ],
          const SizedBox(height: 10.0),
          Row(
            children: [
              OutlinedButton.icon(
                onPressed: _openConfigSheet,
                icon: const Icon(Icons.tune_rounded, size: 15.0),
                label: const Text('配置与绑定'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: StitchTokens.onSurface,
                  side: const BorderSide(color: Color(0xFFE2E8F0)),
                  visualDensity: VisualDensity.compact,
                ),
              ),
              const SizedBox(width: 8.0),
              OutlinedButton.icon(
                onPressed: _openAuditSheet,
                icon: const Icon(Icons.history_rounded, size: 15.0),
                label: const Text('会话审计'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: StitchTokens.onSurface,
                  side: const BorderSide(color: Color(0xFFE2E8F0)),
                  visualDensity: VisualDensity.compact,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _MetaTag extends StatelessWidget {
  final String text;
  final bool isAccent;

  const _MetaTag({required this.text, this.isAccent = false});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7.0, vertical: 2.5),
      decoration: BoxDecoration(
        color: isAccent ? const Color(0xFFEFF6FF) : const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(5.0),
        border: Border.all(
          color: isAccent ? const Color(0xFFBFDBFE) : const Color(0xFFE2E8F0),
        ),
      ),
      child: Text(
        text,
        style: TextStyle(
          fontSize: 11.0,
          fontWeight: FontWeight.w500,
          color: isAccent ? StitchTokens.primary : const Color(0xFF64748B),
        ),
      ),
    );
  }
}
