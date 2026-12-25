import 'package:flutter/material.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/chunk_model.dart';

typedef ChunkCardBuilder = Widget Function(
  ChunkModel chunk, {
  bool isTarget,
  String? roleLabel,
  List<HighlightSpan> highlights,
});

/// 知识库切片抽屉：命中上下文邻接窗内容体
class ChunkContextBody extends StatelessWidget {
  final bool loading;
  final String? error;
  final ChunkContextModel? contextModel;
  final int contextWindow;
  final List<HighlightSpan> initialHighlights;
  final VoidCallback onRetry;
  final VoidCallback onExpandWindow;
  final ChunkCardBuilder buildChunkCard;

  const ChunkContextBody({
    super.key,
    required this.loading,
    required this.error,
    required this.contextModel,
    required this.contextWindow,
    required this.initialHighlights,
    required this.onRetry,
    required this.onExpandWindow,
    required this.buildChunkCard,
  });

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return const Center(
        child: CircularProgressIndicator(
          strokeWidth: 2.0,
          valueColor: AlwaysStoppedAnimation(StitchTokens.primary),
        ),
      );
    }

    if (error != null) {
      return _ChunkErrorRetry(error: error!, onRetry: onRetry);
    }

    final ctx = contextModel;
    if (ctx == null) {
      return const Center(child: Text('未找到目标切片上下文'));
    }

    final firstIndex = ctx.prevChunks.isNotEmpty
        ? ctx.prevChunks.first.chunkIndex
        : ctx.targetChunk.chunkIndex;
    final lastIndex = ctx.nextChunks.isNotEmpty
        ? ctx.nextChunks.last.chunkIndex
        : ctx.targetChunk.chunkIndex;
    final canExpand = contextWindow < 5 &&
        (firstIndex > 0 || lastIndex < ctx.document.chunkCount - 1);

    return ListView(
      children: [
        if (firstIndex > 0 && contextWindow < 5)
          Padding(
            padding: const EdgeInsets.only(bottom: 10.0),
            child: OutlinedButton.icon(
              onPressed: onExpandWindow,
              icon: const Icon(Icons.expand_less_rounded, size: 18.0),
              label: const Text('展开上一段上下文', style: TextStyle(fontSize: 12.5)),
            ),
          ),
        ...ctx.prevChunks.map(
          (c) => Padding(
            padding: const EdgeInsets.only(bottom: 10.0),
            child: buildChunkCard(c, roleLabel: '上文'),
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 10.0),
          child: buildChunkCard(
            ctx.targetChunk,
            isTarget: true,
            roleLabel: '命中',
            highlights: initialHighlights,
          ),
        ),
        ...ctx.nextChunks.map(
          (c) => Padding(
            padding: const EdgeInsets.only(bottom: 10.0),
            child: buildChunkCard(c, roleLabel: '下文'),
          ),
        ),
        if (canExpand && lastIndex < ctx.document.chunkCount - 1)
          OutlinedButton.icon(
            onPressed: onExpandWindow,
            icon: const Icon(Icons.expand_more_rounded, size: 18.0),
            label: const Text('展开下一段上下文', style: TextStyle(fontSize: 12.5)),
          ),
      ],
    );
  }
}

/// 知识库切片抽屉：整篇文档分页列表内容体
class ChunkDocumentBody extends StatelessWidget {
  final bool loading;
  final bool loadingMore;
  final String? error;
  final List<ChunkModel> chunks;
  final int totalChunks;
  final String? initialChunkId;
  final List<HighlightSpan> initialHighlights;
  final VoidCallback onRetry;
  final VoidCallback onLoadMore;
  final ChunkCardBuilder buildChunkCard;

  const ChunkDocumentBody({
    super.key,
    required this.loading,
    required this.loadingMore,
    required this.error,
    required this.chunks,
    required this.totalChunks,
    required this.initialChunkId,
    required this.initialHighlights,
    required this.onRetry,
    required this.onLoadMore,
    required this.buildChunkCard,
  });

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return const Center(
        child: CircularProgressIndicator(
          strokeWidth: 2.0,
          valueColor: AlwaysStoppedAnimation(StitchTokens.primary),
        ),
      );
    }

    if (error != null) {
      return _ChunkErrorRetry(error: error!, onRetry: onRetry);
    }

    if (chunks.isEmpty) {
      return const Center(
        child: Text(
          '暂无符合条件的切片内容',
          style: TextStyle(fontSize: 13.0, color: StitchTokens.outline),
        ),
      );
    }

    final hasMore = chunks.length < totalChunks;

    return ListView.separated(
      itemCount: chunks.length + (hasMore ? 1 : 0),
      separatorBuilder: (_, __) => const SizedBox(height: 12.0),
      itemBuilder: (context, index) {
        if (index == chunks.length) {
          return Center(
            child: OutlinedButton(
              onPressed: loadingMore ? null : onLoadMore,
              child: loadingMore
                  ? const SizedBox(
                      width: 16.0,
                      height: 16.0,
                      child: CircularProgressIndicator(strokeWidth: 2.0),
                    )
                  : Text('加载更多 (${chunks.length} / $totalChunks)'),
            ),
          );
        }

        final chunk = chunks[index];
        final isTarget = chunk.id == initialChunkId;
        return buildChunkCard(
          chunk,
          isTarget: isTarget,
          highlights: isTarget ? initialHighlights : const [],
        );
      },
    );
  }
}

class _ChunkErrorRetry extends StatelessWidget {
  final String error;
  final VoidCallback onRetry;

  const _ChunkErrorRetry({
    required this.error,
    required this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(
            Icons.error_outline_rounded,
            color: StitchTokens.crimsonStop,
            size: 36.0,
          ),
          const SizedBox(height: 8.0),
          Text(
            error,
            style: const TextStyle(
              fontSize: 13.0,
              color: StitchTokens.crimsonStop,
            ),
          ),
          const SizedBox(height: 12.0),
          OutlinedButton(
            onPressed: onRetry,
            child: const Text('重试加载'),
          ),
        ],
      ),
    );
  }
}
