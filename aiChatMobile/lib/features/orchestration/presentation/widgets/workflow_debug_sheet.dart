import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:ai_chat_mobile/features/chat/domain/swarm_timeline_event_model.dart';
import 'package:ai_chat_mobile/features/chat/presentation/widgets/agent_collaboration_timeline.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/workflow_model.dart';
import '../../providers/orchestration_provider.dart';

/// 工作流在线 DAG 流式试跑与 Trace 追踪抽屉
class WorkflowDebugSheet extends ConsumerStatefulWidget {
  final WorkflowItemModel workflow;

  const WorkflowDebugSheet({
    super.key,
    required this.workflow,
  });

  @override
  ConsumerState<WorkflowDebugSheet> createState() => _WorkflowDebugSheetState();
}

class _WorkflowDebugSheetState extends ConsumerState<WorkflowDebugSheet> {
  final _inputController = TextEditingController();
  StreamSubscription<DagDebugStreamEventModel>? _sub;
  bool _running = false;
  String? _traceId;
  String? _finalOutput;
  String? _errorText;
  List<SwarmTimelineEventModel> _timeline = const [];

  @override
  void initState() {
    super.initState();
    final nodes = widget.workflow.draftGraph.nodes;
    for (final n in nodes) {
      if (n.type == 'start' && (n.defaultInput ?? '').trim().isNotEmpty) {
        _inputController.text = n.defaultInput!.trim();
        break;
      }
    }
    if (_inputController.text.isEmpty) {
      _inputController.text = '请输出一段简短的系统巡检诊断示例。';
    }
  }

  @override
  void dispose() {
    _sub?.cancel();
    _inputController.dispose();
    super.dispose();
  }

  Future<void> _startDebug() async {
    final prompt = _inputController.text.trim();
    if (prompt.isEmpty || _running) return;
    _sub?.cancel();
    setState(() {
      _running = true;
      _traceId = null;
      _finalOutput = null;
      _errorText = null;
      _timeline = const [];
    });

    try {
      final stream = await ref
          .read(orchestrationRepositoryProvider)
          .debugRunWorkflow(widget.workflow.id, prompt);
      _sub = stream.listen(
        (evt) {
          if (!mounted) return;
          setState(() {
            if (evt.traceId != null && evt.traceId!.isNotEmpty) {
              _traceId = evt.traceId;
            }
            final tlEvt = evt.timelineEvent;
            if (tlEvt != null) {
              final next = List<SwarmTimelineEventModel>.from(_timeline);
              final idx = next.indexWhere((e) => e.id == tlEvt.id);
              if (idx != -1) {
                next[idx] = tlEvt;
              } else {
                next.add(tlEvt);
              }
              _timeline = next;
            }
            if (evt.timeline.isNotEmpty) {
              _timeline = evt.timeline;
            }
            if (evt.type == 'done') {
              _running = false;
              _finalOutput = evt.content;
            } else if (evt.type == 'error') {
              _running = false;
              _errorText = evt.error ?? evt.content ?? '调试运行失败';
            }
          });
        },
        onError: (err) {
          if (!mounted) return;
          setState(() {
            _running = false;
            _errorText = err.toString();
          });
        },
        onDone: () {
          if (mounted && _running) {
            setState(() => _running = false);
          }
        },
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _running = false;
        _errorText = e.toString().replaceAll('Exception: ', '');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.of(context).size.height * 0.85,
      ),
      padding: EdgeInsets.fromLTRB(
        16.0,
        14.0,
        16.0,
        16.0 + MediaQuery.of(context).viewInsets.bottom,
      ),
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(StitchTokens.radius2Xl),
        ),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '调试 · ${widget.workflow.name}',
                  style: const TextStyle(
                    fontSize: 15.5,
                    fontWeight: FontWeight.w700,
                    color: StitchTokens.onSurface,
                  ),
                ),
              ),
              if (_traceId != null)
                TextButton(
                  onPressed: () {
                    final id = _traceId!;
                    Navigator.of(context).pop();
                    context.push('/traces/$id');
                  },
                  child: Text(
                    'Trace #${_traceId!.length > 8 ? _traceId!.substring(_traceId!.length - 8) : _traceId!}',
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 12.0,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 8.0),
          TextField(
            controller: _inputController,
            maxLines: 2,
            decoration: InputDecoration(
              hintText: '输入工作流试跑指令...',
              filled: true,
              fillColor: const Color(0xFFF8FAFC),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(10.0),
                borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(10.0),
                borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
              ),
            ),
          ),
          const SizedBox(height: 10.0),
          FilledButton.icon(
            onPressed: _running ? null : _startDebug,
            icon: _running
                ? const SizedBox(
                    width: 14.0,
                    height: 14.0,
                    child: CircularProgressIndicator(
                      strokeWidth: 2.0,
                      color: Colors.white,
                    ),
                  )
                : const Icon(Icons.play_arrow_rounded, size: 18.0),
            label: Text(_running ? 'DAG 拓扑执行中...' : '运行调试'),
            style: FilledButton.styleFrom(backgroundColor: StitchTokens.primary),
          ),
          const SizedBox(height: 12.0),
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_timeline.isNotEmpty)
                    AgentCollaborationTimeline(
                      timeline: _timeline,
                      streaming: _running,
                      autoCollapseOnComplete: false,
                    ),
                  if (_errorText != null)
                    Container(
                      padding: const EdgeInsets.all(10.0),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFEF2F2),
                        borderRadius: BorderRadius.circular(10.0),
                      ),
                      child: Text(
                        _errorText!,
                        style: const TextStyle(
                          fontSize: 12.5,
                          color: StitchTokens.crimsonStop,
                        ),
                      ),
                    ),
                  if (_finalOutput != null && _finalOutput!.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.all(12.0),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(10.0),
                        border: Border.all(color: const Color(0xFFE2E8F0)),
                      ),
                      child: SelectableText(
                        _finalOutput!,
                        style: const TextStyle(
                          fontSize: 13.0,
                          height: 1.5,
                          color: StitchTokens.onSurface,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
