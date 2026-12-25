import 'dart:convert';
import 'package:flutter/material.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/tool_model.dart';

/// HITL 高危工具人工审批横幅（免展开直接确认放行或拦截）
class ChatToolApprovalPanel extends StatelessWidget {
  final ToolExecutionRecordModel record;
  final bool isSubmitting;
  final bool canSubmit;
  final VoidCallback onReject;
  final VoidCallback onApprove;

  const ChatToolApprovalPanel({
    super.key,
    required this.record,
    required this.isSubmitting,
    required this.canSubmit,
    required this.onReject,
    required this.onApprove,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Divider(height: 1.0, color: Color(0xFFFDE68A)),
        Padding(
          padding: const EdgeInsets.all(10.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(
                    Icons.shield_outlined,
                    size: 14.0,
                    color: Color(0xFFB45309),
                  ),
                  const SizedBox(width: 6.0),
                  Expanded(
                    child: Text(
                      record.riskReason?.isNotEmpty == true
                          ? record.riskReason!
                          : '高风险工具执行需要您的人工授权确认',
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF92400E),
                      ),
                    ),
                  ),
                ],
              ),
              if (record.args.isNotEmpty) ...[
                const SizedBox(height: 6.0),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(8.0),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF3C7),
                    borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
                  ),
                  child: Text(
                    const JsonEncoder.withIndent('  ').convert(record.args),
                    maxLines: 6,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 10.5,
                      color: Color(0xFF78350F),
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 8.0),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  OutlinedButton(
                    onPressed: isSubmitting || !canSubmit ? null : onReject,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: StitchTokens.crimsonStop,
                      side: const BorderSide(color: Color(0xFFFCA5A5)),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12.0,
                        vertical: 4.0,
                      ),
                      minimumSize: const Size(0, 30.0),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    child: const Text(
                      '拒绝执行',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8.0),
                  FilledButton(
                    onPressed: isSubmitting || !canSubmit ? null : onApprove,
                    style: FilledButton.styleFrom(
                      backgroundColor: StitchTokens.primary,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14.0,
                        vertical: 4.0,
                      ),
                      minimumSize: const Size(0, 30.0),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    child: Text(
                      isSubmitting ? '提交中...' : '批准运行',
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                        color: Colors.white,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// 工具调用生命周期状态徽章（待授权 / 准备调用 / 执行中 / 成功 / 失败 / 已拒绝）
class ChatToolStatusBadge extends StatelessWidget {
  final ToolExecutionRecordModel record;

  const ChatToolStatusBadge({
    super.key,
    required this.record,
  });

  @override
  Widget build(BuildContext context) {
    if (record.isPendingApproval) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 6.0, vertical: 1.5),
        decoration: BoxDecoration(
          color: const Color(0xFFFEF3C7),
          borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
          border: Border.all(color: const Color(0xFFFCD34D)),
        ),
        child: const Text(
          '待授权',
          style: TextStyle(
            fontSize: 10.0,
            fontWeight: FontWeight.w600,
            color: Color(0xFFB45309),
          ),
        ),
      );
    }

    if (record.isCalling) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 6.0, vertical: 1.5),
        decoration: BoxDecoration(
          color: const Color(0xFFF1F5F9),
          borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 8.0,
              height: 8.0,
              child: CircularProgressIndicator(
                strokeWidth: 1.2,
                color: Color(0xFF475467),
              ),
            ),
            SizedBox(width: 4.0),
            Text(
              '准备调用',
              style: TextStyle(
                fontSize: 10.0,
                fontWeight: FontWeight.w500,
                color: Color(0xFF475467),
              ),
            ),
          ],
        ),
      );
    }

    if (record.isExecuting) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 6.0, vertical: 1.5),
        decoration: BoxDecoration(
          color: const Color(0xFFDBEAFE),
          borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
          border: Border.all(color: const Color(0xFFBFDBFE)),
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 8.0,
              height: 8.0,
              child: CircularProgressIndicator(
                strokeWidth: 1.2,
                color: Color(0xFF1D4ED8),
              ),
            ),
            SizedBox(width: 4.0),
            Text(
              '执行中...',
              style: TextStyle(
                fontSize: 10.0,
                fontWeight: FontWeight.w600,
                color: Color(0xFF1D4ED8),
              ),
            ),
          ],
        ),
      );
    }

    if (record.isCompleted) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 6.0, vertical: 1.5),
        decoration: BoxDecoration(
          color: const Color(0xFFECFDF5),
          borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
          border: Border.all(color: const Color(0xFFA7F3D0)),
        ),
        child: const Text(
          '成功',
          style: TextStyle(
            fontSize: 10.0,
            fontWeight: FontWeight.w600,
            color: Color(0xFF047857),
          ),
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6.0, vertical: 1.5),
      decoration: BoxDecoration(
        color: const Color(0xFFFEF2F2),
        borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
        border: Border.all(color: const Color(0xFFFECDD3)),
      ),
      child: Text(
        record.isRejected ? '已拒绝' : '失败',
        style: const TextStyle(
          fontSize: 10.0,
          fontWeight: FontWeight.w600,
          color: Color(0xFFB91C1C),
        ),
      ),
    );
  }
}
