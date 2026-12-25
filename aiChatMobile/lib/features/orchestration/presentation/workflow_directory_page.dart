import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/stitch_tokens.dart';
import '../providers/orchestration_provider.dart';
import 'widgets/workflow_card.dart';

/// 阶段 4：移动端工作流只读目录、拓扑预览与快速调试台
class WorkflowDirectoryPage extends ConsumerWidget {
  const WorkflowDirectoryPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final workflowsAsync = ref.watch(allWorkflowsProvider);

    return Scaffold(
      backgroundColor: StitchTokens.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        title: const Text(
          '智能编排工作流',
          style: TextStyle(
            fontSize: 17.0,
            fontWeight: FontWeight.w700,
            color: StitchTokens.onSurface,
          ),
        ),
        actions: [
          IconButton(
            tooltip: '刷新工作流',
            onPressed: () => ref.invalidate(allWorkflowsProvider),
            icon: const Icon(
              Icons.refresh_rounded,
              color: StitchTokens.onSurface,
            ),
          ),
        ],
      ),
      body: workflowsAsync.when(
        loading: () =>
            const Center(child: CircularProgressIndicator(strokeWidth: 2.2)),
        error: (err, _) => Padding(
          padding: const EdgeInsets.all(16.0),
          child: Container(
            padding: const EdgeInsets.all(14.0),
            decoration: BoxDecoration(
              color: const Color(0xFFFEF2F2),
              borderRadius: BorderRadius.circular(12.0),
              border: Border.all(color: const Color(0xFFFCA5A5)),
            ),
            child: Text(
              '加载工作流目录失败: $err',
              style: const TextStyle(fontSize: 13.0, color: Color(0xFF991B1B)),
            ),
          ),
        ),
        data: (items) {
          if (items.isEmpty) {
            return ListView(
              padding: const EdgeInsets.all(16.0),
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(
                    vertical: 42.0,
                    horizontal: 16.0,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(14.0),
                    border: Border.all(color: const Color(0xFFE2E8F0)),
                  ),
                  child: const Column(
                    children: [
                      Icon(
                        Icons.account_tree_outlined,
                        size: 34.0,
                        color: Color(0xFF94A3B8),
                      ),
                      SizedBox(height: 10.0),
                      Text(
                        '暂无可用工作流',
                        style: TextStyle(
                          fontSize: 14.0,
                          fontWeight: FontWeight.w600,
                          color: StitchTokens.onSurface,
                        ),
                      ),
                      SizedBox(height: 4.0),
                      Text(
                        '在 Web 端画布创建并保存工作流后，可在此实时预览节点拓扑并应用至对话。',
                        textAlign: TextAlign.center,
                        style:
                            TextStyle(fontSize: 12.0, color: Color(0xFF64748B)),
                      ),
                    ],
                  ),
                ),
              ],
            );
          }

          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(allWorkflowsProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16.0),
              itemCount: items.length,
              separatorBuilder: (_, __) => const SizedBox(height: 12.0),
              itemBuilder: (context, idx) => WorkflowCard(workflow: items[idx]),
            ),
          );
        },
      ),
    );
  }
}
