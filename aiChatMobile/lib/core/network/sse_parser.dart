import 'dart:async';
import 'dart:convert';

/// SSE 流式数据块
class SseChunk {
  final String? type;
  final String? delta;
  final String? reasoningDelta;
  final String? finishReason;
  final String? error;
  final String? sessionId;
  final String? searchQuery;
  final String? traceId;
  final int? durationMs;
  final List<Map<String, dynamic>>? rawSources;
  final Map<String, dynamic>? rawTool;
  final List<Map<String, dynamic>>? rawToolCalls;
  final Map<String, dynamic>? rawTimelineEvent;
  final List<Map<String, dynamic>>? rawAgentTimeline;
  final Map<String, dynamic>? rawUsage;
  final Map<String, dynamic>? rawSteer;

  const SseChunk({
    this.type,
    this.delta,
    this.reasoningDelta,
    this.finishReason,
    this.error,
    this.sessionId,
    this.searchQuery,
    this.traceId,
    this.durationMs,
    this.rawSources,
    this.rawTool,
    this.rawToolCalls,
    this.rawTimelineEvent,
    this.rawAgentTimeline,
    this.rawUsage,
    this.rawSteer,
  });

  factory SseChunk.fromJson(Map<String, dynamic> json) {
    return SseChunk(
      type: json['type'] as String?,
      delta: json['delta'] as String?,
      reasoningDelta: json['reasoning_delta'] as String?,
      finishReason: json['finish_reason'] as String?,
      error: (json['error'] ?? json['message']) as String?,
      sessionId: json['sessionId'] as String?,
      searchQuery: json['query'] as String?,
      traceId: json['traceId'] as String?,
      durationMs: (json['durationMs'] as num?)?.toInt(),
      rawSources: (json['sources'] as List?)
          ?.whereType<Map<String, dynamic>>()
          .toList(),
      rawTool: (json['toolCall'] ?? json['tool']) as Map<String, dynamic>?,
      rawToolCalls: (json['toolCalls'] as List?)
          ?.whereType<Map<String, dynamic>>()
          .toList(),
      rawTimelineEvent: json['timelineEvent'] is Map<String, dynamic>
          ? json['timelineEvent'] as Map<String, dynamic>
          : null,
      rawAgentTimeline: (json['agentTimeline'] as List?)
          ?.whereType<Map<String, dynamic>>()
          .toList(),
      rawUsage: json['usage'] is Map<String, dynamic>
          ? json['usage'] as Map<String, dynamic>
          : null,
      rawSteer: json['steer'] is Map<String, dynamic>
          ? json['steer'] as Map<String, dynamic>
          : null,
    );
  }
}

/// SSE 字节流转结构化事件解析器
class SseStreamTransformer
    extends StreamTransformerBase<List<int>, SseChunk> {
  const SseStreamTransformer();

  @override
  Stream<SseChunk> bind(Stream<List<int>> stream) {
    return stream
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        .transform(_lineParserTransformer());
  }

  StreamTransformer<String, SseChunk> _lineParserTransformer() {
    return StreamTransformer<String, SseChunk>.fromHandlers(
      handleData: (String line, EventSink<SseChunk> sink) {
        final trimmed = line.trim();
        if (!trimmed.startsWith('data:')) return;

        final rawPayload = trimmed.substring(5).trim();
        if (rawPayload.isEmpty || rawPayload == '[DONE]') return;

        try {
          final dynamic decoded = jsonDecode(rawPayload);
          if (decoded is Map<String, dynamic>) {
            sink.add(SseChunk.fromJson(decoded));
          }
        } catch (_) {
          // 忽略非 JSON 格式的心跳或注释行
        }
      },
    );
  }
}
