import 'package:flutter/material.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/chunk_model.dart';
import 'chunk_visual_preview_card.dart';
import 'highlighted_chunk_text.dart';

/// 知识库切片明细单卡组件（展示序号、视觉预览、高亮正文与启停/编辑/复制操作）
class ChunkItemCard extends StatelessWidget {
  final ChunkModel chunk;
  final bool isTarget;
  final bool isBusy;
  final String? roleLabel;
  final List<HighlightSpan> highlights;
  final String? highlightKeyword;
  final VoidCallback onToggleEnabled;
  final VoidCallback onEdit;
  final VoidCallback onCopy;

  const ChunkItemCard({
    super.key,
    required this.chunk,
    this.isTarget = false,
    this.isBusy = false,
    this.roleLabel,
    this.highlights = const [],
    this.highlightKeyword,
    required this.onToggleEnabled,
    required this.onEdit,
    required this.onCopy,
  });

  @override
  Widget build(BuildContext context) {
    return Opacity(
      opacity: chunk.isEnabled ? 1.0 : 0.56,
      child: Container(
        padding: const EdgeInsets.all(12.0),
        decoration: BoxDecoration(
          color: isTarget
              ? const Color(0xFFEFF6FF)
              : StitchTokens.surfaceContainerLow,
          borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
          border: Border.all(
            color: isTarget
                ? StitchTokens.primary
                : StitchTokens.outlineVariant.withValues(alpha: 0.35),
            width: isTarget ? 1.4 : 1.0,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                if (roleLabel != null) ...[
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6.0,
                      vertical: 2.0,
                    ),
                    decoration: BoxDecoration(
                      color: isTarget
                          ? StitchTokens.primary
                          : const Color(0xFFE2E8F0),
                      borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
                    ),
                    child: Text(
                      roleLabel!,
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w700,
                        color:
                            isTarget ? Colors.white : const Color(0xFF475569),
                      ),
                    ),
                  ),
                  const SizedBox(width: 6.0),
                ],
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6.0,
                    vertical: 2.0,
                  ),
                  decoration: BoxDecoration(
                    color: StitchTokens.primary.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(StitchTokens.radiusSm),
                  ),
                  child: Text(
                    '#${chunk.chunkIndex + 1}',
                    style: const TextStyle(
                      fontSize: 11.0,
                      fontWeight: FontWeight.w700,
                      color: StitchTokens.primary,
                    ),
                  ),
                ),
                const SizedBox(width: 8.0),
                Text(
                  '${chunk.charCount} 字符',
                  style: const TextStyle(
                    fontSize: 11.0,
                    color: StitchTokens.outline,
                  ),
                ),
                if (!chunk.isEnabled) ...[
                  const SizedBox(width: 6.0),
                  const Text(
                    '已停用',
                    style: TextStyle(
                      fontSize: 10.5,
                      color: StitchTokens.crimsonStop,
                    ),
                  ),
                ],
                const Spacer(),
                IconButton(
                  icon: Icon(
                    chunk.isEnabled
                        ? Icons.visibility_rounded
                        : Icons.visibility_off_rounded,
                    size: 16.0,
                    color: chunk.isEnabled
                        ? StitchTokens.playbackEmerald
                        : StitchTokens.outline,
                  ),
                  onPressed: isBusy ? null : onToggleEnabled,
                  tooltip: chunk.isEnabled ? '停用切片' : '启用切片',
                  constraints: const BoxConstraints(),
                  padding: const EdgeInsets.symmetric(horizontal: 6.0),
                ),
                IconButton(
                  icon: const Icon(
                    Icons.edit_outlined,
                    size: 16.0,
                    color: StitchTokens.outline,
                  ),
                  onPressed: isBusy ? null : onEdit,
                  tooltip: '编辑切片',
                  constraints: const BoxConstraints(),
                  padding: const EdgeInsets.symmetric(horizontal: 6.0),
                ),
                IconButton(
                  icon: const Icon(
                    Icons.copy_rounded,
                    size: 16.0,
                    color: StitchTokens.outline,
                  ),
                  onPressed: onCopy,
                  tooltip: '复制切片',
                  constraints: const BoxConstraints(),
                  padding: const EdgeInsets.only(left: 6.0),
                ),
              ],
            ),
            const SizedBox(height: 8.0),
            if (chunk.resolvedVisualAssetUrl != null)
              ChunkVisualPreviewCard(
                imageUrl: chunk.resolvedVisualAssetUrl!,
                visualType: chunk.visualType,
                pageNumber: chunk.pageNumber,
                height: 148.0,
              ),
            HighlightedChunkText(
              content: chunk.content,
              highlights: highlights,
              keyword: highlightKeyword,
              style: const TextStyle(
                fontSize: 13.0,
                color: StitchTokens.onSurface,
                height: 1.5,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
