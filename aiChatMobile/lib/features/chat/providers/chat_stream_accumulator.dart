import 'package:flutter/foundation.dart' show debugPrint, kDebugMode;
import '../../../core/network/sse_parser.dart';
import '../domain/chat_message_model.dart';
import '../domain/swarm_timeline_event_model.dart';
import '../domain/tool_model.dart';

/// 单次 SSE 流式会话的事件归约与快照构建器
class ChatStreamAccumulator {
  final bool isKnowledgeBaseEnabled;
  final bool isWebSearchEnabled;

  final StringBuffer contentBuffer = StringBuffer();
  final StringBuffer reasoningBuffer = StringBuffer();
  final List<ToolExecutionRecordModel> toolCalls = [];
  final List<SwarmTimelineEventModel> agentTimeline = [];
  final List<SteerInterventionModel> steers = [];

  String? finishReason;
  String? traceId;
  int? durationMs;
  int? totalTokens;
  String? searchStatus;
  List<SearchSourceModel>? sources;

  ChatStreamAccumulator({
    required this.isKnowledgeBaseEnabled,
    required this.isWebSearchEnabled,
  }) : searchStatus =
            (isWebSearchEnabled || isKnowledgeBaseEnabled) ? 'searching' : null;

  /// 归约单条 SSE 数据块；返回 true 表示结构状态变更需立即刷新 UI
  bool applyChunk(SseChunk chunk) {
    var structuralChanged = false;

    if (chunk.traceId != null && chunk.traceId!.isNotEmpty) {
      traceId = chunk.traceId;
    }

    if (chunk.finishReason != null) {
      finishReason = chunk.finishReason;
      structuralChanged = true;
    }

    if (chunk.type == 'agent_timeline_event' &&
        chunk.rawTimelineEvent != null) {
      structuralChanged =
          _upsertTimelineEvent(chunk.rawTimelineEvent!) || structuralChanged;
    }

    if (chunk.rawAgentTimeline != null && chunk.rawAgentTimeline!.isNotEmpty) {
      structuralChanged =
          _replaceTimeline(chunk.rawAgentTimeline!) || structuralChanged;
    }

    if (chunk.type == 'steer_applied' && chunk.rawSteer != null) {
      structuralChanged =
          _upsertSteer(chunk.rawSteer!) || structuralChanged;
    }

    if (chunk.durationMs != null) {
      durationMs = chunk.durationMs;
    }

    if (chunk.rawUsage != null) {
      totalTokens =
          (chunk.rawUsage!['totalTokens'] as num?)?.toInt() ?? totalTokens;
    }

    if (chunk.type == 'search_start') {
      searchStatus = 'searching';
      structuralChanged = true;
    } else if (chunk.type == 'search_sources' ||
        (chunk.type == 'done' && chunk.rawSources != null)) {
      if (chunk.rawSources != null && chunk.rawSources!.isNotEmpty) {
        sources = chunk.rawSources!
            .map((source) => SearchSourceModel.fromJson(source))
            .toList();
      }
      searchStatus = 'done';
      structuralChanged = true;
    }

    if ((chunk.type == 'tool_call_start' ||
            chunk.type == 'tool_call_result' ||
            chunk.type == 'tool_result' ||
            chunk.type == 'tool_approval_required') &&
        chunk.rawTool != null) {
      structuralChanged =
          _mergeSingleToolCall(chunk.rawTool!) || structuralChanged;
    }

    if (chunk.rawToolCalls != null && chunk.rawToolCalls!.isNotEmpty) {
      structuralChanged =
          _mergeToolCallList(chunk.rawToolCalls!) || structuralChanged;
    }

    if (chunk.reasoningDelta != null) {
      reasoningBuffer.write(chunk.reasoningDelta);
    }

    if (chunk.delta != null) {
      contentBuffer.write(chunk.delta);
      if (sources == null || sources!.isEmpty) {
        searchStatus = null;
      }
    }

    return structuralChanged;
  }

  /// 将当前已累积的流式状态投影为新的助手消息快照
  ChatMessageModel applyToMessage(
    ChatMessageModel message, {
    required int elapsedSeconds,
  }) {
    return message.copyWith(
      content: contentBuffer.toString(),
      reasoningContent:
          reasoningBuffer.isNotEmpty ? reasoningBuffer.toString() : null,
      reasoningDurationSeconds: elapsedSeconds,
      status:
          finishReason != null ? MessageStatus.done : MessageStatus.streaming,
      searchStatus: searchStatus,
      sources: sources ?? message.sources,
      toolCalls: List<ToolExecutionRecordModel>.from(toolCalls),
      agentTimeline: List<SwarmTimelineEventModel>.from(agentTimeline),
      steers: List<SteerInterventionModel>.from(steers),
      traceId: traceId ?? message.traceId,
      durationMs: durationMs ?? message.durationMs,
      totalTokens: totalTokens ?? message.totalTokens,
      isKnowledgeBaseEnabled: isKnowledgeBaseEnabled,
      isWebSearchEnabled: isWebSearchEnabled,
    );
  }

  bool _upsertTimelineEvent(Map<String, dynamic> rawEvent) {
    try {
      final event = SwarmTimelineEventModel.fromJson(rawEvent);
      final idx = agentTimeline.indexWhere((item) => item.id == event.id);
      if (idx != -1) {
        agentTimeline[idx] = event;
      } else {
        agentTimeline.add(event);
      }
      return true;
    } catch (e) {
      _logParseFailure('agent_timeline_event', e);
      return false;
    }
  }

  bool _replaceTimeline(List<Map<String, dynamic>> rawList) {
    try {
      final parsed = rawList.map(SwarmTimelineEventModel.fromJson).toList();
      agentTimeline
        ..clear()
        ..addAll(parsed);
      return true;
    } catch (e) {
      _logParseFailure('agentTimeline', e);
      return false;
    }
  }

  bool _upsertSteer(Map<String, dynamic> rawSteer) {
    try {
      final steer = SteerInterventionModel.fromJson(rawSteer);
      final idx = steers.indexWhere((item) => item.id == steer.id);
      if (idx != -1) {
        steers[idx] = steer;
      } else {
        steers.add(steer);
      }
      return true;
    } catch (e) {
      _logParseFailure('steer_applied', e);
      return false;
    }
  }

  bool _mergeSingleToolCall(Map<String, dynamic> rawTool) {
    try {
      final incoming = ToolExecutionRecordModel.fromJson(rawTool);
      final existingIndex = toolCalls.indexWhere(
        (record) =>
            record.id == incoming.id ||
            (record.name == incoming.name && record.isCalling),
      );
      if (existingIndex != -1) {
        final prev = toolCalls[existingIndex];
        toolCalls[existingIndex] = incoming.copyWith(
          approvalId: incoming.approvalId ?? prev.approvalId,
          riskLevel: incoming.riskLevel ?? prev.riskLevel,
          riskReason: incoming.riskReason ?? prev.riskReason,
        );
      } else {
        toolCalls.add(incoming);
      }
      return true;
    } catch (e) {
      _logParseFailure('tool_call', e);
      return false;
    }
  }

  bool _mergeToolCallList(List<Map<String, dynamic>> rawList) {
    try {
      for (final raw in rawList) {
        final record = ToolExecutionRecordModel.fromJson(raw);
        final existingIndex =
            toolCalls.indexWhere((item) => item.id == record.id);
        if (existingIndex != -1) {
          toolCalls[existingIndex] = record;
        } else {
          toolCalls.add(record);
        }
      }
      return true;
    } catch (e) {
      _logParseFailure('toolCalls', e);
      return false;
    }
  }

  void _logParseFailure(String eventName, Object error) {
    if (kDebugMode) {
      debugPrint('[ChatStreamAccumulator] 忽略损坏的 $eventName 载荷: $error');
    }
  }
}
