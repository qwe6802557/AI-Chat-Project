import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ai_chat_mobile/core/network/sse_parser.dart';
import 'package:ai_chat_mobile/features/chat/data/file_upload_repository.dart';
import 'package:ai_chat_mobile/features/chat/domain/chat_message_model.dart';
import 'package:ai_chat_mobile/features/chat/domain/file_attachment_model.dart';
import 'package:ai_chat_mobile/features/chat/domain/model_info.dart';
import 'package:ai_chat_mobile/features/chat/domain/tool_model.dart';
import 'package:ai_chat_mobile/features/chat/providers/chat_attachment_uploader.dart';
import 'package:ai_chat_mobile/features/chat/providers/chat_send_helper.dart';
import 'package:ai_chat_mobile/features/chat/providers/chat_state.dart';
import 'package:ai_chat_mobile/features/chat/providers/chat_stream_accumulator.dart';

void main() {
  group('ChatStreamAccumulator', () {
    ChatMessageModel buildPlaceholder() => ChatMessageModel(
          id: 'assistant-1',
          sessionId: 'sess-1',
          role: 'assistant',
          content: '',
          status: MessageStatus.streaming,
          createdAt: DateTime(2026, 12, 25),
        );

    test('正确归约推理增量、正文增量、来源检索与 finishReason 状态切换', () {
      final acc = ChatStreamAccumulator(
        isKnowledgeBaseEnabled: false,
        isWebSearchEnabled: true,
      );

      expect(acc.searchStatus, 'searching');
      expect(acc.applyChunk(const SseChunk(reasoningDelta: '思考中')), isFalse);
      expect(acc.applyChunk(const SseChunk(delta: '你好')), isFalse);
      expect(acc.searchStatus, isNull);

      final changed = acc.applyChunk(
        const SseChunk(
          type: 'search_sources',
          rawSources: [
            {'title': 'Flutter Docs', 'url': 'https://flutter.dev'},
          ],
          traceId: 'trace-123',
          durationMs: 420,
          rawUsage: {'totalTokens': 256},
          finishReason: 'stop',
        ),
      );
      expect(changed, isTrue);

      final snapshot = acc.applyToMessage(buildPlaceholder(), elapsedSeconds: 2);
      expect(snapshot.content, '你好');
      expect(snapshot.reasoningContent, '思考中');
      expect(snapshot.status, MessageStatus.done);
      expect(snapshot.searchStatus, 'done');
      expect(snapshot.sources.length, 1);
      expect(snapshot.traceId, 'trace-123');
      expect(snapshot.durationMs, 420);
      expect(snapshot.totalTokens, 256);
    });

    test('工具审批与执行结果合并时保留审批元数据并支持时间线与 Steer 幂等更新', () {
      final acc = ChatStreamAccumulator(
        isKnowledgeBaseEnabled: true,
        isWebSearchEnabled: false,
      );

      acc.applyChunk(
        const SseChunk(
          type: 'tool_approval_required',
          rawTool: {
            'id': 'call-1',
            'name': 'shell_exec',
            'status': 'awaiting_approval',
            'approvalId': 'ap-9',
            'riskLevel': 'high',
            'riskReason': '执行系统命令',
          },
        ),
      );
      acc.applyChunk(
        const SseChunk(
          type: 'tool_call_result',
          rawTool: {
            'id': 'call-1',
            'name': 'shell_exec',
            'status': 'success',
          },
        ),
      );
      acc.applyChunk(
        const SseChunk(
          type: 'agent_timeline_event',
          rawTimelineEvent: {
            'id': 'evt-1',
            'type': 'handoff',
            'agentName': 'Planner',
            'status': 'running',
          },
        ),
      );
      acc.applyChunk(
        const SseChunk(
          type: 'agent_timeline_event',
          rawTimelineEvent: {
            'id': 'evt-1',
            'type': 'handoff',
            'agentName': 'Planner',
            'status': 'completed',
          },
        ),
      );
      acc.applyChunk(
        const SseChunk(
          type: 'steer_applied',
          rawSteer: {
            'id': 'st-1',
            'message': '请聚焦性能指标',
            'type': 'guide',
          },
        ),
      );

      final snapshot = acc.applyToMessage(buildPlaceholder(), elapsedSeconds: 3);
      expect(snapshot.toolCalls.length, 1);
      expect(snapshot.toolCalls.first.status, 'success');
      expect(snapshot.toolCalls.first.approvalId, 'ap-9');
      expect(snapshot.toolCalls.first.riskLevel, 'high');
      expect(snapshot.agentTimeline.length, 1);
      expect(snapshot.agentTimeline.first.status, 'completed');
      expect(snapshot.steers.length, 1);
      expect(snapshot.steers.first.message, '请聚焦性能指标');
    });
  });

  group('ChatAttachmentUploader 状态合并', () {
    test('文档与图片上传成功/失败时仅更新对应批次并按类型填充解析文本', () {
      const existing = AttachmentItem(
        id: 'att-0',
        name: 'prev.png',
        sizeBytes: 100,
        isImage: true,
        status: AttachmentUploadStatus.success,
      );
      const pendingDoc = AttachmentItem(
        id: 'att-1',
        name: 'spec.md',
        sizeBytes: 512,
        isImage: false,
        status: AttachmentUploadStatus.uploading,
      );

      final successList = ChatAttachmentUploader.applyUploadSuccess(
        currentList: const [existing, pendingDoc],
        batch: const [pendingDoc],
        results: const [
          UploadedImageResult(
            id: 'srv-1',
            url: 'https://example.com/spec.md',
            name: 'spec.md',
            mime: 'text/markdown',
            sizeBytes: 512,
            charCount: 120,
            extractedText: '# Spec',
          ),
        ],
        kind: ChatAttachmentKind.document,
      );

      expect(successList[0].status, AttachmentUploadStatus.success);
      expect(successList[1].serverFileId, 'srv-1');
      expect(successList[1].charCount, 120);
      expect(successList[1].textContent, '# Spec');
      expect(successList[1].status, AttachmentUploadStatus.success);

      final failedList = ChatAttachmentUploader.applyUploadFailure(
        currentList: const [existing, pendingDoc],
        batch: const [pendingDoc],
        errorMessage: '网络超时',
      );
      expect(failedList[0].status, AttachmentUploadStatus.success);
      expect(failedList[1].status, AttachmentUploadStatus.error);
      expect(failedList[1].errorMessage, '网络超时');
    });
  });

  group('ChatSendHelper 预检与 HITL 状态更新', () {
    test('按选中模型真实费率校验阶梯按量起步积分并拼装本地文档内容', () {
      const dynamicModel = ModelInfo(
        id: 'qiniu/glm-5.4',
        name: 'GLM-5.4',
        category: '深度推理 (Reasoning)',
        tag: '深度思考',
        description: '阶梯按量模型',
        latency: '50ms',
        contextWindow: '1M',
        cost: 20,
        billingMode: 'token_usage_with_reserve',
        icon: Icons.psychology_alt_rounded,
      );

      final blocked = ChatSendHelper.prepareOutbound(
        state: const ChatState(
          selectedModel: 'qiniu/glm-5.4',
          availableModels: [dynamicModel],
          creditsRemaining: 10,
        ),
        rawText: '帮我分析',
      );
      expect(blocked.payload, isNull);
      expect(blocked.errorMessage, contains('起步需消耗 20 积分'));

      final ready = ChatSendHelper.prepareOutbound(
        state: const ChatState(
          selectedModel: 'qiniu/glm-5.4',
          availableModels: [dynamicModel],
          creditsRemaining: 50,
          pendingAttachments: [
            AttachmentItem(
              id: 'doc-1',
              name: 'notes.md',
              sizeBytes: 120,
              isImage: false,
              textContent: '关键指标 99.9%',
              status: AttachmentUploadStatus.success,
            ),
          ],
        ),
        rawText: '',
      );
      expect(ready.errorMessage, isNull);
      expect(ready.payload, isNotNull);
      expect(ready.payload!.requiredCredits, 20);
      expect(ready.payload!.fullMessage, contains('[附件: notes.md]'));
      expect(ready.payload!.fullMessage, contains('关键指标 99.9%'));
    });

    test('HITL 工具审批批准与拒绝正确执行乐观状态转换', () {
      final msg = ChatMessageModel(
        id: 'm1',
        sessionId: 's1',
        role: 'assistant',
        content: '',
        createdAt: DateTime(2026, 12, 25),
        toolCalls: const [
          ToolExecutionRecordModel(
            id: 't1',
            name: 'shell_exec',
            title: '终端命令',
            status: 'awaiting_approval',
            approvalId: 'ap-1',
            result: ToolExecutionResultModel(status: 'pending'),
          ),
        ],
      );

      final approved = ChatSendHelper.applyToolApprovalDecision(
        [msg],
        approvalId: 'ap-1',
        approved: true,
      );
      expect(approved.first.toolCalls.first.status, 'executing');

      final rejected = ChatSendHelper.applyToolApprovalDecision(
        [msg],
        approvalId: 'ap-1',
        approved: false,
        reason: '高危指令已拦截',
      );
      expect(rejected.first.toolCalls.first.status, 'rejected');
      expect(rejected.first.toolCalls.first.result.error, '高危指令已拦截');
    });
  });
}
