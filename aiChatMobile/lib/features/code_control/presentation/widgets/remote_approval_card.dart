import 'dart:convert';
import 'package:flutter/material.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/code_control_models.dart';

/// 远程待审批卡片（统一承载高危工具裁决与 Plan 架构蓝图审批/修订）
class RemoteApprovalCard extends StatelessWidget {
  final RemoteApprovalModel approval;
  final bool isSubmitting;
  final VoidCallback onApprove;
  final VoidCallback onReject;
  final ValueChanged<String>? onRequestPlanRevision;

  const RemoteApprovalCard({
    super.key,
    required this.approval,
    required this.isSubmitting,
    required this.onApprove,
    required this.onReject,
    this.onRequestPlanRevision,
  });

  Future<void> _showReviseSheet(BuildContext context) async {
    final note = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: StitchTokens.surfaceContainerLowest,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(StitchTokens.radius2Xl),
        ),
      ),
      builder: (_) => _PlanRevisionSheet(shortCode: approval.shortCode),
    );
    if (note != null && note.isNotEmpty) {
      onRequestPlanRevision?.call(note);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isPlan = approval.isPlan;
    final headerBg = isPlan ? const Color(0xFFEFF6FF) : const Color(0xFFFFFBEB);
    final borderColor =
        isPlan ? const Color(0xFFBFDBFE) : const Color(0xFFFCD34D);
    final accentColor = isPlan ? StitchTokens.primary : const Color(0xFFB45309);

    return Container(
      decoration: BoxDecoration(
        color: StitchTokens.surfaceContainerLowest,
        borderRadius: BorderRadius.circular(StitchTokens.radiusXl),
        border: Border.all(color: borderColor, width: 1.0),
        boxShadow: [
          BoxShadow(
            color: const Color(0xFF0F172A).withValues(alpha: 0.04),
            blurRadius: 12.0,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14.0, vertical: 10.0),
            color: headerBg,
            child: Row(
              children: [
                Icon(
                  isPlan ? Icons.explore_outlined : Icons.shield_outlined,
                  size: 16.0,
                  color: accentColor,
                ),
                const SizedBox(width: 6.0),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6.0,
                    vertical: 2.0,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.85),
                    borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
                    border: Border.all(color: borderColor),
                  ),
                  child: Text(
                    '#${approval.shortCode}',
                    style: TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 11.0,
                      fontWeight: FontWeight.w700,
                      color: accentColor,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
                const SizedBox(width: 8.0),
                Expanded(
                  child: Text(
                    isPlan ? 'Plan 架构蓝图待审批' : '高危工具执行待授权',
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                      color: accentColor,
                    ),
                  ),
                ),
                Text(
                  _riskLabel(approval.riskLevel),
                  style: TextStyle(
                    fontSize: 11.0,
                    fontWeight: FontWeight.w600,
                    color: accentColor,
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(14.0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  approval.title,
                  style: const TextStyle(
                    fontSize: 14.5,
                    fontWeight: FontWeight.w700,
                    color: StitchTokens.onSurface,
                  ),
                ),
                const SizedBox(height: 4.0),
                Text(
                  '${approval.deviceName}${approval.projectName.isNotEmpty ? ' · ${approval.projectName}' : ''}${approval.toolName != null ? ' · ${approval.toolName}' : ''}',
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 11.5,
                    color: StitchTokens.onSurfaceVariant,
                  ),
                ),
                if (isPlan)
                  _buildPlanBody()
                else
                  _buildToolBody(),
                const SizedBox(height: 12.0),
                Row(
                  children: [
                    if (isPlan && onRequestPlanRevision != null) ...[
                      OutlinedButton(
                        onPressed: isSubmitting ? null : onReject,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: StitchTokens.crimsonStop,
                          side: const BorderSide(color: Color(0xFFFCA5A5)),
                          minimumSize: const Size(64.0, 44.0),
                          padding: const EdgeInsets.symmetric(horizontal: 12.0),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(
                              StitchTokens.radiusLg,
                            ),
                          ),
                        ),
                        child: const Text(
                          '驳回',
                          style: TextStyle(
                            fontSize: 13.0,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8.0),
                    ],
                    Expanded(
                      child: OutlinedButton(
                        onPressed: isSubmitting
                            ? null
                            : (isPlan && onRequestPlanRevision != null
                                ? () => _showReviseSheet(context)
                                : onReject),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: isPlan && onRequestPlanRevision != null
                              ? StitchTokens.onSurfaceVariant
                              : StitchTokens.crimsonStop,
                          side: BorderSide(
                            color: isPlan && onRequestPlanRevision != null
                                ? const Color(0xFFCBD5E1)
                                : const Color(0xFFFCA5A5),
                          ),
                          minimumSize: const Size(0, 44.0),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(
                              StitchTokens.radiusLg,
                            ),
                          ),
                        ),
                        child: Text(
                          isPlan && onRequestPlanRevision != null
                              ? '补充修订'
                              : '拒绝执行',
                          style: const TextStyle(
                            fontSize: 13.0,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8.0),
                    Expanded(
                      child: FilledButton(
                        onPressed: isSubmitting ? null : onApprove,
                        style: FilledButton.styleFrom(
                          backgroundColor: StitchTokens.primary,
                          minimumSize: const Size(0, 44.0),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(
                              StitchTokens.radiusLg,
                            ),
                          ),
                        ),
                        child: Text(
                          isSubmitting
                              ? '提交中...'
                              : (isPlan ? '批准执行' : '批准运行'),
                          style: const TextStyle(
                            fontSize: 13.0,
                            fontWeight: FontWeight.w600,
                            color: Colors.white,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildToolBody() {
    final hasArgs = approval.payload.isNotEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (approval.riskReason != null &&
            approval.riskReason!.trim().isNotEmpty) ...[
          const SizedBox(height: 8.0),
          Text(
            approval.riskReason!,
            style: const TextStyle(
              fontSize: 12.5,
              color: Color(0xFF92400E),
              height: 1.4,
            ),
          ),
        ],
        if (hasArgs) ...[
          const SizedBox(height: 8.0),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10.0),
            decoration: BoxDecoration(
              color: const Color(0xFFFEF3C7),
              borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
            ),
            child: Text(
              const JsonEncoder.withIndent('  ').convert(approval.payload),
              maxLines: 6,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontFamily: 'monospace',
                fontSize: 11.0,
                color: Color(0xFF78350F),
                height: 1.45,
              ),
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildPlanBody() {
    final steps = approval.planSteps;
    final files = approval.planTargetFiles;
    final verifyCmd = approval.planVerificationCommand;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (steps.isNotEmpty) ...[
          const SizedBox(height: 10.0),
          ...steps.take(5).toList().asMap().entries.map((entry) {
            final idx = (entry.key + 1).toString().padLeft(2, '0');
            return Padding(
              padding: const EdgeInsets.only(bottom: 5.0),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    idx,
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 11.0,
                      fontWeight: FontWeight.w700,
                      color: StitchTokens.primary,
                      fontFeatures: [FontFeature.tabularFigures()],
                    ),
                  ),
                  const SizedBox(width: 8.0),
                  Expanded(
                    child: Text(
                      entry.value,
                      style: const TextStyle(
                        fontSize: 12.5,
                        color: StitchTokens.onSurface,
                        height: 1.4,
                      ),
                    ),
                  ),
                ],
              ),
            );
          }),
        ],
        if (files.isNotEmpty) ...[
          const SizedBox(height: 6.0),
          Wrap(
            spacing: 6.0,
            runSpacing: 6.0,
            children: files.take(6).map((file) {
              return Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 8.0,
                  vertical: 3.0,
                ),
                decoration: BoxDecoration(
                  color: StitchTokens.surfaceContainerLow,
                  borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
                ),
                child: Text(
                  file,
                  style: const TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 10.5,
                    color: StitchTokens.onSurfaceVariant,
                  ),
                ),
              );
            }).toList(),
          ),
        ],
        if (verifyCmd != null) ...[
          const SizedBox(height: 8.0),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 10.0, vertical: 7.0),
            decoration: BoxDecoration(
              color: StitchTokens.codeBg,
              borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
            ),
            child: Text(
              verifyCmd,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontFamily: 'monospace',
                fontSize: 11.0,
                color: Color(0xFFE2E8F0),
              ),
            ),
          ),
        ],
      ],
    );
  }

  String _riskLabel(String level) {
    switch (level) {
      case 'critical':
        return '严重';
      case 'high':
        return '高风险';
      case 'medium':
        return '中风险';
      default:
        return '常规';
    }
  }
}

/// 独立持有 TextEditingController，避免底部弹窗退场动画期间提前 dispose
class _PlanRevisionSheet extends StatefulWidget {
  final String shortCode;

  const _PlanRevisionSheet({required this.shortCode});

  @override
  State<_PlanRevisionSheet> createState() => _PlanRevisionSheetState();
}

class _PlanRevisionSheetState extends State<_PlanRevisionSheet> {
  final TextEditingController _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(
        16.0,
        16.0,
        16.0,
        MediaQuery.of(context).viewInsets.bottom + 20.0,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            '补充蓝图修订意见 · #${widget.shortCode}',
            style: const TextStyle(
              fontSize: 15.5,
              fontWeight: FontWeight.w700,
              color: StitchTokens.onSurface,
            ),
          ),
          const SizedBox(height: 10.0),
          TextField(
            controller: _controller,
            maxLines: 3,
            autofocus: true,
            decoration: InputDecoration(
              hintText: '说明需要调整的步骤、边界或验证方式...',
              filled: true,
              fillColor: StitchTokens.surfaceContainerLow,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                borderSide: const BorderSide(color: Color(0xFFD0D5DD)),
              ),
            ),
          ),
          const SizedBox(height: 12.0),
          FilledButton(
            onPressed: () {
              final text = _controller.text.trim();
              if (text.isNotEmpty) {
                Navigator.of(context).pop(text);
              }
            },
            style: FilledButton.styleFrom(
              backgroundColor: StitchTokens.primary,
              minimumSize: const Size.fromHeight(44.0),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
              ),
            ),
            child: const Text('发送修订意见'),
          ),
        ],
      ),
    );
  }
}
