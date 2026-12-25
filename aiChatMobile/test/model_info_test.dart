import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ai_chat_mobile/core/network/dio_client.dart';
import 'package:ai_chat_mobile/core/storage/hive_storage_service.dart';
import 'package:ai_chat_mobile/core/storage/secure_storage_service.dart';
import 'package:ai_chat_mobile/features/chat/data/chat_repository.dart';
import 'package:ai_chat_mobile/features/chat/presentation/widgets/model_switcher_bottom_sheet.dart';

class _MockModelHttpAdapter implements HttpClientAdapter {
  final Map<String, dynamic> payload;

  _MockModelHttpAdapter(this.payload);

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    return ResponseBody.fromString(
      jsonEncode(payload),
      200,
      headers: {
        Headers.contentTypeHeader: ['application/json; charset=utf-8'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

class _DummySecureStorage extends SecureStorageService {
  @override
  Future<String?> getToken() async => 'test-token';
}

void main() {
  group('ModelSwitcher Configuration', () {
    test('模型列表完整包含 4 个对话模型、排序与 PC 端一致并严格排除纯生图模型', () {
      final modelIds = kAvailableChatModels.map((m) => m.id).toList();

      // 与 PC 端 PREFERRED_MODEL_ORDER 严格一致的顺序
      expect(modelIds, [
        'deepseek/deepseek-v4.1-flash-1214',
        'glm-4-flash',
        'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
        'Qwen/Qwen2.5-Coder-7B-Instruct',
      ]);

      // 严格隔离生图专用模型
      expect(modelIds.contains('grok-imagine-image-lite'), isFalse);
      expect(modelIds.contains('grok-imagine-image-2.0'), isFalse);

      // 默认主力模型为 5 算力点，其余预置对话模型为 10 算力点
      expect(kAvailableChatModels.first.isDefault, isTrue);
      expect(kAvailableChatModels.first.cost, 5);
      expect(kAvailableChatModels.first.costLabel, '5 算力点/次');
      for (final m in kAvailableChatModels.skip(1)) {
        expect(m.cost, 10);
      }
    });

    testWidgets('无启用 Gemini 模型时隐藏顶部分组 Tab 并直接展示可用模型', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ModelSwitcherBottomSheet(
              currentModel: 'grok-chat-fast',
              availableModels: const [
                ModelInfo(
                  id: 'grok-chat-fast',
                  name: 'Grok Chat Fast',
                  category: '代码极速',
                  tag: '默认推荐',
                  description: '快速聊天模型',
                  latency: '50ms',
                  contextWindow: '128k',
                  cost: 10,
                  icon: Icons.bolt_rounded,
                  isDefault: true,
                ),
                ModelInfo(
                  id: 'spark-x2.6-4b',
                  name: 'Spark-X2.6-4B (轻量开源)',
                  category: '深度推理 (Reasoning)',
                  tag: '免费推理',
                  description: '端侧轻量高效语言模型',
                  latency: '50ms',
                  contextWindow: '1M',
                  cost: 0,
                  icon: Icons.psychology_alt_rounded,
                ),
              ],
              onModelSelected: (_) {},
            ),
          ),
        ),
      );

      expect(find.text('Gemini 系列'), findsNothing);
      expect(find.text('其它模型'), findsNothing);
      expect(find.text('Spark-X2.6-4B (轻量开源)'), findsOneWidget);
    });

    testWidgets('启用 Gemini 模型时展示分组 Tab，并在动态停用后即时隐藏', (tester) async {
      const geminiModel = ModelInfo(
        id: 'gemini-2.5-flash',
        name: 'Gemini 2.5 Flash',
        category: '通用全能',
        tag: '在线可用',
        description: 'Gemini Flash',
        latency: '50ms',
        contextWindow: '1M',
        cost: 10,
        icon: Icons.auto_awesome_rounded,
      );
      const grokModel = ModelInfo(
        id: 'grok-chat-fast',
        name: 'Grok Chat Fast',
        category: '代码极速',
        tag: '默认推荐',
        description: '快速聊天模型',
        latency: '50ms',
        contextWindow: '128k',
        cost: 10,
        icon: Icons.bolt_rounded,
        isDefault: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ModelSwitcherBottomSheet(
              currentModel: 'gemini-2.5-flash',
              availableModels: const [geminiModel, grokModel],
              onModelSelected: (_) {},
            ),
          ),
        ),
      );

      expect(find.text('Gemini 系列'), findsOneWidget);
      expect(find.text('Gemini 2.5 Flash'), findsOneWidget);
      expect(find.text('其它模型'), findsOneWidget);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ModelSwitcherBottomSheet(
              currentModel: 'grok-chat-fast',
              availableModels: const [grokModel],
              onModelSelected: (_) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Gemini 系列'), findsNothing);
      expect(find.text('其它模型'), findsNothing);
      expect(find.text('Grok Chat Fast'), findsOneWidget);
    });

    test('动态供应商模型依据 supportsReasoning/reasoningCapability 识别深度思考分类', () async {
      final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000'))
        ..httpClientAdapter = _MockModelHttpAdapter({
          'code': 0,
          'data': [
            {
              'id': 'm-qiniu-glm54',
              'modelId': 'qiniu/glm-5.4',
              'modelName': 'GLM-5.4',
              'category': 'chat',
              'isActive': true,
              'creditCost': 20,
              'contextLength': 1000000,
              'supportsReasoning': true,
              'reasoningCapability': 'raw',
              'provider': {
                'id': 'p-qiniu',
                'name': 'Qiniu',
                'isActive': true,
                'adapterType': 'openai_compatible',
              },
            },
            {
              'id': 'm-qiniu-conatus',
              'modelId': 'qiniu/conatus-free',
              'modelName': 'Conatus Free',
              'category': 'chat',
              'isActive': true,
              'creditCost': 0,
              'contextLength': 128000,
              'supportsReasoning': true,
              'reasoningCapability': 'raw',
              'provider': {
                'id': 'p-qiniu',
                'name': 'Qiniu',
                'isActive': true,
                'adapterType': 'openai_compatible',
              },
            },
          ],
        });

      final repo = ChatRepository(
        DioClient(storageService: _DummySecureStorage(), customDio: dio),
        HiveStorageService(),
      );

      final models = await repo.getActiveChatModels();
      expect(models.length, 2);
      expect(models[0].category, '深度推理 (Reasoning)');
      expect(models[0].tag, '免费推理');
      expect(models[1].category, '深度推理 (Reasoning)');
      expect(models[1].tag, '深度思考');
    });
  });
}
