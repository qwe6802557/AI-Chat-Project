import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import '../../../core/constants/api_constants.dart';
import '../../../core/network/dio_client.dart';
import '../domain/code_control_models.dart';

/// ERJ Code 远程控制面 HTTP 与 SSE 通信仓储
class CodeControlRepository {
  final DioClient _client;

  CodeControlRepository(this._client);

  Map<String, dynamic> _unwrapData(dynamic raw) {
    if (raw is Map<String, dynamic>) {
      if (raw['code'] is int && raw['code'] != 0) {
        throw Exception(raw['message']?.toString() ?? '控制面请求失败');
      }
      final data = raw['data'];
      if (data is Map<String, dynamic>) {
        return data;
      }
      return raw;
    }
    throw Exception('控制面响应格式无效');
  }

  Future<CodeControlOverviewModel> getOverview() async {
    final resp = await _client.dio.get(ApiConstants.codeControlOverview);
    return CodeControlOverviewModel.fromJson(_unwrapData(resp.data));
  }

  Future<CodeSessionDetailModel> getSessionDetail(String sessionId) async {
    final resp = await _client.dio.get(
      ApiConstants.codeControlSessionDetail(sessionId),
    );
    return CodeSessionDetailModel.fromJson(_unwrapData(resp.data));
  }

  Future<RemoteApprovalModel> decideApproval({
    required String approvalId,
    required String decision,
    String? note,
    String? executorModelId,
  }) async {
    final resp = await _client.dio.post(
      ApiConstants.codeControlApprovalDecide(approvalId),
      data: {
        'decision': decision,
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
        if (executorModelId != null && executorModelId.trim().isNotEmpty)
          'executorModelId': executorModelId.trim(),
      },
    );
    final payload = _unwrapData(resp.data);
    return RemoteApprovalModel.fromJson(
      payload['approval'] as Map<String, dynamic>? ?? payload,
    );
  }

  Future<void> steerSession({
    required String sessionId,
    required String message,
  }) async {
    final resp = await _client.dio.post(
      ApiConstants.codeControlSessionSteer(sessionId),
      data: {'message': message.trim()},
    );
    _unwrapData(resp.data);
  }

  Future<void> stopSession(String sessionId) async {
    final resp = await _client.dio.post(
      ApiConstants.codeControlSessionStop(sessionId),
    );
    _unwrapData(resp.data);
  }

  Future<ImPairCodeResult> generateImPairCode() async {
    final resp = await _client.dio.post(ApiConstants.codeControlImPairCode);
    return ImPairCodeResult.fromJson(_unwrapData(resp.data));
  }

  Future<RemoteImTargetModel> updateImTarget({
    required String targetId,
    bool? isEnabled,
    bool? notifyOnComplete,
  }) async {
    final resp = await _client.dio.patch(
      ApiConstants.codeControlImTarget(targetId),
      data: {
        if (isEnabled != null) 'isEnabled': isEnabled,
        if (notifyOnComplete != null) 'notifyOnComplete': notifyOnComplete,
      },
    );
    return RemoteImTargetModel.fromJson(_unwrapData(resp.data));
  }

  Future<void> deleteImTarget(String targetId) async {
    final resp = await _client.dio.delete(
      ApiConstants.codeControlImTarget(targetId),
    );
    _unwrapData(resp.data);
  }

  /// 连接实时控制面 SSE 事件流（与 SseStreamTransformer 同构行解析）
  Future<Stream<Map<String, dynamic>>> connectEventStream({
    required CancelToken cancelToken,
  }) async {
    final response = await _client.dio.get<ResponseBody>(
      ApiConstants.codeControlEventsStream,
      cancelToken: cancelToken,
      options: Options(
        responseType: ResponseType.stream,
        headers: const {'Accept': 'text/event-stream'},
        receiveTimeout: const Duration(hours: 1),
      ),
    );
    final body = response.data;
    if (body == null) {
      throw Exception('控制面实时事件流为空');
    }

    return body.stream
        .map<List<int>>((Uint8List chunk) => chunk)
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        .transform(
      StreamTransformer<String, Map<String, dynamic>>.fromHandlers(
        handleData: (line, sink) {
          final trimmed = line.trim();
          if (!trimmed.startsWith('data:')) return;
          final raw = trimmed.substring(5).trim();
          if (raw.isEmpty || raw == '[DONE]') return;
          try {
            final decoded = jsonDecode(raw);
            if (decoded is Map<String, dynamic>) {
              sink.add(decoded);
            }
          } catch (_) {
            // 忽略非 JSON 心跳注释帧
          }
        },
      ),
    );
  }
}
