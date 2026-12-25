import 'package:flutter/material.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/chunk_model.dart';

/// 唤起切片正文编辑弹窗，确认后返回修剪后的新正文
Future<String?> showChunkEditDialog(BuildContext context, ChunkModel chunk) async {
  final controller = TextEditingController(text: chunk.content);
  try {
    return await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(StitchTokens.radiusXl),
        ),
        title: Text(
          '编辑切片 #${chunk.chunkIndex + 1}',
          style: const TextStyle(fontSize: 16.0, fontWeight: FontWeight.w700),
        ),
        content: TextField(
          controller: controller,
          maxLines: 7,
          minLines: 4,
          decoration: InputDecoration(
            hintText: '修改切片正文后将自动重算向量...',
            filled: true,
            fillColor: StitchTokens.surfaceContainerLow,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
              borderSide: BorderSide.none,
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text(
              '取消',
              style: TextStyle(color: StitchTokens.outline),
            ),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: StitchTokens.primary,
              elevation: 0,
            ),
            onPressed: () {
              final text = controller.text.trim();
              if (text.isNotEmpty) {
                Navigator.of(ctx).pop(text);
              }
            },
            child: const Text('保存重算', style: TextStyle(color: Colors.white)),
          ),
        ],
      ),
    );
  } finally {
    controller.dispose();
  }
}
