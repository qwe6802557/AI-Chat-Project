import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/memory_models.dart';
import '../../providers/memory_providers.dart';

/// 手动录入情境记忆底部抽屉（独立托管输入控制器生命周期）
class CreateMemorySheet extends ConsumerStatefulWidget {
  final void Function(String message, {bool isError}) onFeedback;

  const CreateMemorySheet({
    super.key,
    required this.onFeedback,
  });

  static Future<void> show(
    BuildContext context, {
    required void Function(String message, {bool isError}) onFeedback,
  }) {
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20.0)),
      ),
      builder: (_) => CreateMemorySheet(onFeedback: onFeedback),
    );
  }

  @override
  ConsumerState<CreateMemorySheet> createState() => _CreateMemorySheetState();
}

class _CreateMemorySheetState extends ConsumerState<CreateMemorySheet> {
  MemoryCategory _selectedCategory = MemoryCategory.fact;
  final TextEditingController _contentController = TextEditingController();

  @override
  void dispose() {
    _contentController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final text = _contentController.text.trim();
    if (text.length < 2) {
      widget.onFeedback('记忆内容至少需要 2 个字符', isError: true);
      return;
    }

    final result = await ref.read(memoryVaultProvider.notifier).createMemory(
          category: _selectedCategory,
          content: text,
        );
    if (!mounted) return;
    if (result != null) {
      Navigator.of(context).pop();
      widget.onFeedback(
        result.isMerged ? '已与高度相似记忆合并更新' : '已保存新记忆',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isCreating = ref.watch(memoryVaultProvider).isCreatingMemory;
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;

    return Padding(
      padding: EdgeInsets.fromLTRB(16.0, 16.0, 16.0, bottomInset + 20.0),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                '手动记录情境记忆',
                style: TextStyle(
                  fontSize: 16.0,
                  fontWeight: FontWeight.w700,
                  color: StitchTokens.onSurface,
                ),
              ),
              IconButton(
                icon: const Icon(Icons.close_rounded, size: 20.0),
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
          const SizedBox(height: 8.0),
          Wrap(
            spacing: 8.0,
            runSpacing: 6.0,
            children: MemoryCategory.values.map((cat) {
              final active = _selectedCategory == cat;
              return ChoiceChip(
                label: Text('${cat.label} (${cat.code})'),
                selected: active,
                selectedColor: StitchTokens.onSurface,
                labelStyle: TextStyle(
                  fontSize: 12.0,
                  color:
                      active ? Colors.white : StitchTokens.onSurfaceVariant,
                ),
                onSelected: (_) => setState(() => _selectedCategory = cat),
              );
            }).toList(),
          ),
          const SizedBox(height: 12.0),
          TextField(
            controller: _contentController,
            maxLines: 3,
            maxLength: 1000,
            decoration: InputDecoration(
              hintText: '输入需要长期记住的事实、偏好、技术决策或待办...',
              hintStyle: const TextStyle(fontSize: 13.0),
              filled: true,
              fillColor: StitchTokens.surfaceContainerLow,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                borderSide:
                    const BorderSide(color: StitchTokens.surfaceVariant),
              ),
            ),
          ),
          const SizedBox(height: 10.0),
          SizedBox(
            width: double.infinity,
            height: 44.0,
            child: ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: StitchTokens.primary,
                foregroundColor: Colors.white,
                elevation: 0,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(StitchTokens.radiusLg),
                ),
              ),
              onPressed: isCreating ? null : _submit,
              child: Text(isCreating ? '向量化入库中...' : '保存记忆'),
            ),
          ),
        ],
      ),
    );
  }
}
