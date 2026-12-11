import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/tool_model.dart';

/// 单个工具执行结果展示卡片（沉浸式渐进三段式折叠面板 + HITL 高危审批操作卡）
class ChatToolExecutionCard extends StatefulWidget {
  final ToolExecutionRecordModel toolRecord;
  final Future<void> Function(String approvalId, bool approved)? onDecideApproval;

  const ChatToolExecutionCard({
    super.key,
    required this.toolRecord,
    this.onDecideApproval,
  });

  @override
  State<ChatToolExecutionCard> createState() => _ChatToolExecutionCardState();
}

class _ChatToolExecutionCardState extends State<ChatToolExecutionCard> {
  bool _isExpanded = false;
  bool _isSubmittingDecision = false;

  Future<void> _submitDecision(bool approved) async {
    final approvalId = widget.toolRecord.approvalId;
    final callback = widget.onDecideApproval;
    if (approvalId == null || callback == null || _isSubmittingDecision) return;
    setState(() {
      _isSubmittingDecision = true;
    });
    try {
      await callback(approvalId, approved);
    } finally {
      if (mounted) {
        setState(() {
          _isSubmittingDecision = false;
        });
      }
    }
  }

  IconData _resolveToolIcon(String name) {
    switch (name) {
      case 'calculator':
        return Icons.calculate_rounded;
      case 'clock_calendar':
        return Icons.schedule_rounded;
      case 'weather':
        return Icons.wb_sunny_rounded;
      case 'web_search_v2':
        return Icons.language_rounded;
      case 'url_fetcher':
        return Icons.link_rounded;
      case 'code_interpreter':
        return Icons.terminal_rounded;
      default:
        return Icons.extension_rounded;
    }
  }

  String _resolveToolTitle(String name, String title) {
    if (title.isNotEmpty && title != name && title != '工具调用') {
      return title;
    }
    switch (name) {
      case 'calculator':
        return '计算器';
      case 'clock_calendar':
        return '时钟与日历';
      case 'weather':
        return '天气查询';
      case 'web_search_v2':
        return '深度联网搜索';
      case 'url_fetcher':
        return '网页读取';
      case 'code_interpreter':
        return '代码沙箱';
      default:
        return title.isNotEmpty ? title : name;
    }
  }

  String _formatOutput(dynamic output, String? rawOutput) {
    if (rawOutput != null && rawOutput.isNotEmpty) {
      return rawOutput;
    }
    if (output == null) {
      return '无返回值';
    }
    if (output is String) {
      return output;
    }
    try {
      const encoder = JsonEncoder.withIndent('  ');
      return encoder.convert(output);
    } catch (_) {
      return output.toString();
    }
  }

  void _copyToClipboard(String content) {
    Clipboard.setData(ClipboardData(text: content));
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('已复制执行结果到剪贴板'),
        duration: Duration(seconds: 1),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final record = widget.toolRecord;
    final isCalling = record.isCalling;
    final isExecuting = record.isExecuting;
    final isPendingApproval = record.isPendingApproval;
    final isSuccess = record.isCompleted;
    final isFailed = record.isFailed;

    final borderColor = isPendingApproval
        ? const Color(0xFFFCD34D)
        : (isFailed
            ? const Color(0xFFFECACA)
            : (isExecuting
                ? const Color(0xFF93C5FD)
                : const Color(0xFFE2E8F0)));

    final bgColor = isPendingApproval
        ? const Color(0xFFFFFBEB)
        : (isFailed
            ? const Color(0xFFFFF5F5)
            : (isExecuting
                ? const Color(0xFFF0F7FF)
                : const Color(0xFFF8FAFC)));

    final formattedOutput = _formatOutput(record.result.output, record.result.rawOutput);

    return Container(
      margin: const EdgeInsets.only(bottom: 8.0),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
        border: Border.all(color: borderColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // 卡片头部（点击可展开/折叠）
          Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
              onTap: () {
                setState(() {
                  _isExpanded = !_isExpanded;
                });
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10.0, vertical: 8.0),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(4.0),
                      decoration: BoxDecoration(
                        color: isFailed
                            ? const Color(0xFFFEF2F2)
                            : const Color(0xFFEFF6FF),
                        borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
                      ),
                      child: Icon(
                        _resolveToolIcon(record.name),
                        size: 14.0,
                        color: isFailed
                            ? StitchTokens.crimsonStop
                            : StitchTokens.primaryContainer,
                      ),
                    ),
                    const SizedBox(width: 8.0),
                    Expanded(
                      child: Text(
                        _resolveToolTitle(record.name, record.title),
                        style: const TextStyle(
                          fontSize: 12.0,
                          fontWeight: FontWeight.w600,
                          color: Color(0xFF334155),
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const SizedBox(width: 6.0),
                    // 渐进状态徽章
                    _buildStatusBadge(
                      isCalling,
                      isExecuting,
                      isPendingApproval,
                      isSuccess,
                      isFailed,
                      record.isRejected,
                    ),
                    if (!isCalling && !isExecuting && !isPendingApproval) ...[
                      const SizedBox(width: 6.0),
                      // 耗时胶囊
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 5.0, vertical: 1.5),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF1F5F9),
                          borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
                        ),
                        child: Text(
                          '${record.effectiveDurationMs}ms',
                          style: const TextStyle(
                            fontSize: 10.0,
                            fontWeight: FontWeight.w500,
                            color: Color(0xFF64748B),
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(width: 4.0),
                    AnimatedRotation(
                      turns: _isExpanded ? 0.5 : 0.0,
                      duration: const Duration(milliseconds: 200),
                      child: const Icon(
                        Icons.keyboard_arrow_down_rounded,
                        size: 16.0,
                        color: Color(0xFF94A3B8),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),

          // HITL 高危工具人工审批横幅（无需手动展开即可一键放行或拦截）
          if (isPendingApproval) ...[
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
                        onPressed: _isSubmittingDecision ||
                                widget.onDecideApproval == null
                            ? null
                            : () => _submitDecision(false),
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
                          style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600),
                        ),
                      ),
                      const SizedBox(width: 8.0),
                      FilledButton(
                        onPressed: _isSubmittingDecision ||
                                widget.onDecideApproval == null
                            ? null
                            : () => _submitDecision(true),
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
                          _isSubmittingDecision ? '提交中...' : '批准运行',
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

          // 展开内容区域
          if (_isExpanded && !isPendingApproval) ...[
            const Divider(height: 1.0, color: Color(0xFFE2E8F0)),
            Padding(
              padding: const EdgeInsets.all(10.0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // 入参展示（如有）
                  if (record.args.isNotEmpty) ...[
                    const Text(
                      '调用参数:',
                      style: TextStyle(
                        fontSize: 11.0,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF64748B),
                      ),
                    ),
                    const SizedBox(height: 4.0),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(8.0),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF1F5F9),
                        borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
                      ),
                      child: Text(
                        const JsonEncoder.withIndent('  ').convert(record.args),
                        style: const TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 11.0,
                          color: Color(0xFF334155),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8.0),
                  ],

                  if (isCalling)
                    _buildPendingBox('正在准备工具调用参数...')
                  else if (isExecuting)
                    _buildPendingBox('正在等待工具执行返回...')
                  else ...[
                    // 执行结果标题与复制按钮
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          isSuccess ? '执行结果:' : '错误详情:',
                          style: TextStyle(
                            fontSize: 11.0,
                            fontWeight: FontWeight.w600,
                            color: isSuccess
                                ? const Color(0xFF64748B)
                                : const Color(0xFFDC2626),
                          ),
                        ),
                        InkWell(
                          onTap: () => _copyToClipboard(
                              record.result.error ?? formattedOutput),
                          borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
                          child: const Padding(
                            padding: EdgeInsets.symmetric(horizontal: 4.0, vertical: 2.0),
                            child: Row(
                              children: [
                                Icon(Icons.copy_rounded, size: 11.0, color: Color(0xFF64748B)),
                                SizedBox(width: 2.0),
                                Text(
                                  '复制',
                                  style: TextStyle(fontSize: 10.0, color: Color(0xFF64748B)),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4.0),

                    // 执行结果/错误代码框
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(8.0),
                      decoration: BoxDecoration(
                        color: isFailed ? const Color(0xFFFEF2F2) : const Color(0xFF1E293B),
                        borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
                        border: isFailed
                            ? Border.all(color: const Color(0xFFFECACA))
                            : null,
                      ),
                      child: SelectableText(
                        record.result.error ?? formattedOutput,
                        style: TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 11.0,
                          height: 1.4,
                          color: isFailed ? const Color(0xFFB91C1C) : const Color(0xFFF8FAFC),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildStatusBadge(
    bool isCalling,
    bool isExecuting,
    bool isPendingApproval,
    bool isSuccess,
    bool isFailed,
    bool isRejected,
  ) {
    if (isPendingApproval) {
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

    if (isCalling) {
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
              child: CircularProgressIndicator(strokeWidth: 1.2, color: Color(0xFF475467)),
            ),
            SizedBox(width: 4.0),
            Text(
              '准备调用',
              style: TextStyle(fontSize: 10.0, fontWeight: FontWeight.w500, color: Color(0xFF475467)),
            ),
          ],
        ),
      );
    }

    if (isExecuting) {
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
              child: CircularProgressIndicator(strokeWidth: 1.2, color: Color(0xFF1D4ED8)),
            ),
            SizedBox(width: 4.0),
            Text(
              '执行中...',
              style: TextStyle(fontSize: 10.0, fontWeight: FontWeight.w600, color: Color(0xFF1D4ED8)),
            ),
          ],
        ),
      );
    }

    if (isSuccess) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 6.0, vertical: 1.5),
        decoration: BoxDecoration(
          color: const Color(0xFFECFDF5),
          borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
          border: Border.all(color: const Color(0xFFA7F3D0)),
        ),
        child: const Text(
          '成功',
          style: TextStyle(fontSize: 10.0, fontWeight: FontWeight.w600, color: Color(0xFF047857)),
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
        isRejected ? '已拒绝' : '失败',
        style: const TextStyle(fontSize: 10.0, fontWeight: FontWeight.w600, color: Color(0xFFB91C1C)),
      ),
    );
  }

  Widget _buildPendingBox(String text) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(8.0),
      decoration: BoxDecoration(
        color: const Color(0xFFF0F7FF),
        borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
      ),
      child: Row(
        children: [
          const SizedBox(
            width: 10.0,
            height: 10.0,
            child: CircularProgressIndicator(strokeWidth: 1.5, color: Color(0xFF2563EB)),
          ),
          const SizedBox(width: 8.0),
          Text(
            text,
            style: const TextStyle(fontSize: 11.0, color: Color(0xFF2563EB)),
          ),
        ],
      ),
    );
  }
}

/// 助手消息内部的工具调用聚合展示容器
class ChatToolExecutionGallery extends StatelessWidget {
  final List<ToolExecutionRecordModel> toolCalls;
  final Future<void> Function(String approvalId, bool approved)? onDecideApproval;

  const ChatToolExecutionGallery({
    super.key,
    required this.toolCalls,
    this.onDecideApproval,
  });

  @override
  Widget build(BuildContext context) {
    if (toolCalls.isEmpty) return const SizedBox.shrink();

    return Container(
      margin: const EdgeInsets.only(bottom: 8.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: toolCalls
            .map(
              (rec) => ChatToolExecutionCard(
                key: ValueKey(rec.id),
                toolRecord: rec,
                onDecideApproval: onDecideApproval,
              ),
            )
            .toList(),
      ),
    );
  }
}
