import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../data/knowledge_base_repository.dart';
import '../../domain/chunk_model.dart';
import '../../domain/document_model.dart';
import 'chunk_body_views.dart';
import 'chunk_edit_dialog.dart';
import 'chunk_item_card.dart';

/// 知识库切片明细审阅与命中上下文抽屉
class ChunkDetailDrawer extends ConsumerStatefulWidget {
  final DocumentModel? document;
  final String? initialChunkId;
  final String? initialDocumentTitle;
  final List<HighlightSpan> initialHighlights;
  final String? searchQuery;

  const ChunkDetailDrawer({
    super.key,
    this.document,
    this.initialChunkId,
    this.initialDocumentTitle,
    this.initialHighlights = const [],
    this.searchQuery,
  });

  /// 从文档列表进入：分页审阅与治理切片
  static Future<void> show(
    BuildContext context, {
    required DocumentModel document,
  }) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useRootNavigator: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => ChunkDetailDrawer(document: document),
    );
  }

  /// 从检索评测命中卡片进入：直达上下文邻接窗预览
  static Future<void> showHitContext(
    BuildContext context, {
    required String chunkId,
    String? documentTitle,
    List<HighlightSpan> highlights = const [],
    String? query,
  }) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useRootNavigator: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => ChunkDetailDrawer(
        initialChunkId: chunkId,
        initialDocumentTitle: documentTitle,
        initialHighlights: highlights,
        searchQuery: query,
      ),
    );
  }

  @override
  ConsumerState<ChunkDetailDrawer> createState() => _ChunkDetailDrawerState();
}

class _ChunkDetailDrawerState extends ConsumerState<ChunkDetailDrawer> {
  static const int _pageSize = 20;

  late bool _isContextMode;
  bool _loading = true;
  String? _error;

  // 上下文预览态
  ChunkContextModel? _contextModel;
  int _contextWindow = 1;

  // 文档全量切片浏览态
  String? _activeDocId;
  String _activeDocTitle = '';
  int _docChunkCount = 0;
  int _docCharCount = 0;
  List<ChunkModel> _chunks = [];
  int _totalChunks = 0;
  int _page = 1;
  bool _loadingMore = false;
  bool _enabledOnly = false;
  String _keyword = '';
  final TextEditingController _keywordController = TextEditingController();
  Timer? _debounceTimer;

  String? _updatingChunkId;

  @override
  void initState() {
    super.initState();
    _isContextMode = widget.initialChunkId != null;
    if (_isContextMode) {
      _activeDocTitle = widget.initialDocumentTitle ?? '命中切片上下文';
      _loadContext();
    } else if (widget.document != null) {
      _activeDocId = widget.document!.id;
      _activeDocTitle = widget.document!.title;
      _docChunkCount = widget.document!.chunkCount;
      _docCharCount = widget.document!.charCount;
      _loadDocChunks(reset: true);
    } else {
      _loading = false;
      _error = '未指定文档或切片标识';
    }
  }

  @override
  void dispose() {
    _debounceTimer?.cancel();
    _keywordController.dispose();
    super.dispose();
  }

  Future<void> _loadContext() async {
    final chunkId = widget.initialChunkId;
    if (chunkId == null) return;

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final repo = ref.read(knowledgeBaseRepositoryProvider);
      final ctxModel = await repo.getChunkContext(chunkId, window: _contextWindow);
      if (mounted) {
        setState(() {
          _contextModel = ctxModel;
          _activeDocId = ctxModel.document.id;
          _activeDocTitle = ctxModel.document.title;
          _docChunkCount = ctxModel.document.chunkCount;
          _docCharCount = ctxModel.document.charCount;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString().replaceAll('Exception:', '').trim();
          _loading = false;
        });
      }
    }
  }

  Future<void> _loadDocChunks({required bool reset}) async {
    final docId = _activeDocId;
    if (docId == null) return;

    if (reset) {
      setState(() {
        _page = 1;
        _loading = true;
        _error = null;
      });
    } else {
      setState(() {
        _loadingMore = true;
      });
    }

    try {
      final repo = ref.read(knowledgeBaseRepositoryProvider);
      final paged = await repo.getChunksPaged(
        docId,
        page: _page,
        pageSize: _pageSize,
        keyword: _keyword,
        enabledOnly: _enabledOnly,
      );
      if (mounted) {
        setState(() {
          if (reset) {
            _chunks = paged.items;
          } else {
            _chunks = [..._chunks, ...paged.items];
          }
          _totalChunks = paged.total;
          _loading = false;
          _loadingMore = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString().replaceAll('Exception:', '').trim();
          _loading = false;
          _loadingMore = false;
        });
      }
    }
  }

  void _onKeywordChanged(String val) {
    _debounceTimer?.cancel();
    _debounceTimer = Timer(const Duration(milliseconds: 350), () {
      _keyword = val.trim();
      _loadDocChunks(reset: true);
    });
  }

  void _switchToDocumentMode() {
    setState(() {
      _isContextMode = false;
    });
    _loadDocChunks(reset: true);
  }

  void _expandContextWindow() {
    if (_contextWindow >= 5) return;
    _contextWindow += 1;
    _loadContext();
  }

  void _syncUpdatedChunk(ChunkModel updated) {
    _chunks = _chunks.map((c) => c.id == updated.id ? updated : c).toList();
    if (_contextModel != null) {
      final cm = _contextModel!;
      _contextModel = ChunkContextModel(
        document: cm.document,
        targetChunk: cm.targetChunk.id == updated.id ? updated : cm.targetChunk,
        prevChunks: cm.prevChunks.map((c) => c.id == updated.id ? updated : c).toList(),
        nextChunks: cm.nextChunks.map((c) => c.id == updated.id ? updated : c).toList(),
        window: cm.window,
      );
    }
  }

  Future<void> _toggleChunkEnabled(ChunkModel chunk) async {
    setState(() => _updatingChunkId = chunk.id);
    try {
      final repo = ref.read(knowledgeBaseRepositoryProvider);
      final updated = await repo.updateChunk(chunk.id, isEnabled: !chunk.isEnabled);
      if (mounted) {
        setState(() {
          _syncUpdatedChunk(updated);
          _updatingChunkId = null;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(updated.isEnabled ? '切片已恢复参与召回' : '切片已停用'),
            duration: const Duration(seconds: 2),
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() => _updatingChunkId = null);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('更新失败: $e')),
        );
      }
    }
  }

  Future<void> _showEditDialog(ChunkModel chunk) async {
    final newContent = await showChunkEditDialog(context, chunk);
    if (newContent == null || newContent == chunk.content) return;

    setState(() => _updatingChunkId = chunk.id);
    try {
      final repo = ref.read(knowledgeBaseRepositoryProvider);
      final updated = await repo.updateChunk(chunk.id, content: newContent);
      if (mounted) {
        setState(() {
          _syncUpdatedChunk(updated);
          _updatingChunkId = null;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('切片已更新并重新计算语义向量'),
            duration: Duration(seconds: 2),
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() => _updatingChunkId = null);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('保存失败: $e')),
        );
      }
    }
  }

  void _copyChunkText(String content) {
    Clipboard.setData(ClipboardData(text: content));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: const Text('切片内容已复制到剪贴板'),
        duration: const Duration(seconds: 2),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.of(context).size.height * 0.88,
      ),
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(StitchTokens.radius2Xl),
        ),
      ),
      padding: EdgeInsets.fromLTRB(
        20.0,
        14.0,
        20.0,
        MediaQuery.of(context).padding.bottom + 16.0,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Center(
            child: Container(
              width: 36.0,
              height: 4.0,
              decoration: BoxDecoration(
                color: StitchTokens.outlineVariant.withValues(alpha: 0.6),
                borderRadius: BorderRadius.circular(StitchTokens.radiusFull),
              ),
            ),
          ),
          const SizedBox(height: 14.0),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _activeDocTitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 16.0,
                        fontWeight: FontWeight.w700,
                        color: StitchTokens.onSurface,
                      ),
                    ),
                    const SizedBox(height: 2.0),
                    Text(
                      _isContextMode
                          ? '命中上下文预览 · 窗口 ±$_contextWindow 段'
                          : '共 $_docChunkCount 个切片 · $_docCharCount 字符',
                      style: const TextStyle(
                        fontSize: 12.0,
                        color: StitchTokens.outline,
                      ),
                    ),
                  ],
                ),
              ),
              if (_isContextMode && _activeDocId != null)
                TextButton(
                  onPressed: _switchToDocumentMode,
                  child: const Text('整篇切片', style: TextStyle(fontSize: 12.0)),
                ),
              if (!_isContextMode && _contextModel != null)
                TextButton(
                  onPressed: () => setState(() => _isContextMode = true),
                  child: const Text('返回上下文', style: TextStyle(fontSize: 12.0)),
                ),
              IconButton(
                icon: const Icon(Icons.close_rounded, size: 20.0, color: StitchTokens.outline),
                onPressed: () => Navigator.of(context).pop(),
                splashRadius: 20.0,
              ),
            ],
          ),
          if (!_isContextMode) ...[
            const SizedBox(height: 10.0),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _keywordController,
                    onChanged: _onKeywordChanged,
                    decoration: InputDecoration(
                      hintText: '输入关键词筛选切片...',
                      hintStyle: const TextStyle(fontSize: 12.5, color: StitchTokens.outline),
                      prefixIcon: const Icon(Icons.search_rounded, size: 18.0, color: StitchTokens.outline),
                      filled: true,
                      fillColor: StitchTokens.surfaceContainerLow,
                      contentPadding: const EdgeInsets.symmetric(horizontal: 12.0, vertical: 8.0),
                      isDense: true,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(StitchTokens.radiusMd),
                        borderSide: BorderSide.none,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 8.0),
                FilterChip(
                  label: const Text('仅启用', style: TextStyle(fontSize: 11.5)),
                  selected: _enabledOnly,
                  onSelected: (selected) {
                    setState(() => _enabledOnly = selected);
                    _loadDocChunks(reset: true);
                  },
                ),
              ],
            ),
          ],
          const SizedBox(height: 10.0),
          const Divider(height: 1.0, color: StitchTokens.surfaceVariant),
          const SizedBox(height: 10.0),
          Expanded(
            child: _isContextMode
                ? ChunkContextBody(
                    loading: _loading,
                    error: _error,
                    contextModel: _contextModel,
                    contextWindow: _contextWindow,
                    initialHighlights: widget.initialHighlights,
                    onRetry: _loadContext,
                    onExpandWindow: _expandContextWindow,
                    buildChunkCard: _buildChunkCard,
                  )
                : ChunkDocumentBody(
                    loading: _loading,
                    loadingMore: _loadingMore,
                    error: _error,
                    chunks: _chunks,
                    totalChunks: _totalChunks,
                    initialChunkId: widget.initialChunkId,
                    initialHighlights: widget.initialHighlights,
                    onRetry: () => _loadDocChunks(reset: true),
                    onLoadMore: () {
                      _page += 1;
                      _loadDocChunks(reset: false);
                    },
                    buildChunkCard: _buildChunkCard,
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildChunkCard(
    ChunkModel chunk, {
    bool isTarget = false,
    String? roleLabel,
    List<HighlightSpan> highlights = const [],
  }) {
    return ChunkItemCard(
      chunk: chunk,
      isTarget: isTarget,
      isBusy: _updatingChunkId == chunk.id,
      roleLabel: roleLabel,
      highlights: highlights,
      highlightKeyword:
          widget.searchQuery ?? (_keyword.isNotEmpty ? _keyword : null),
      onToggleEnabled: () => _toggleChunkEnabled(chunk),
      onEdit: () => _showEditDialog(chunk),
      onCopy: () => _copyChunkText(chunk.content),
    );
  }
}
