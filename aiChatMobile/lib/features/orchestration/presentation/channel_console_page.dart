import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/stitch_tokens.dart';
import '../providers/orchestration_provider.dart';
import 'widgets/channel_instance_card.dart';

/// 阶段 4：五大 IM 智能助理通道移动端控制台（含企微智能机器人 wecom_bot）
class ChannelConsolePage extends ConsumerWidget {
  const ChannelConsolePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final instancesAsync = ref.watch(channelInstancesProvider);

    return Scaffold(
      backgroundColor: StitchTokens.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        title: const Text(
          'IM 智能助理通道',
          style: TextStyle(
            fontSize: 17.0,
            fontWeight: FontWeight.w700,
            color: StitchTokens.onSurface,
          ),
        ),
        actions: [
          IconButton(
            tooltip: '刷新通道状态',
            onPressed: () => ref.invalidate(channelInstancesProvider),
            icon: const Icon(
              Icons.refresh_rounded,
              color: StitchTokens.onSurface,
            ),
          ),
        ],
      ),
      body: instancesAsync.when(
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
              '加载通道列表失败: $err',
              style: const TextStyle(fontSize: 13.0, color: Color(0xFF991B1B)),
            ),
          ),
        ),
        data: (instances) => RefreshIndicator(
          onRefresh: () async => ref.invalidate(channelInstancesProvider),
          child: ListView.separated(
            padding: const EdgeInsets.all(16.0),
            itemCount: instances.length,
            separatorBuilder: (_, __) => const SizedBox(height: 12.0),
            itemBuilder: (context, idx) =>
                ChannelInstanceCard(instance: instances[idx]),
          ),
        ),
      ),
    );
  }
}
