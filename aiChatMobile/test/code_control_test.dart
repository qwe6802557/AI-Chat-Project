import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ai_chat_mobile/core/network/dio_client.dart';
import 'package:ai_chat_mobile/core/storage/secure_storage_service.dart';
import 'package:ai_chat_mobile/features/auth/data/auth_repository.dart';
import 'package:ai_chat_mobile/features/auth/providers/auth_provider.dart';
import 'package:ai_chat_mobile/features/chat/presentation/widgets/chat_top_header.dart';
import 'package:ai_chat_mobile/features/code_control/data/code_control_repository.dart';
import 'package:ai_chat_mobile/features/code_control/domain/code_control_models.dart';
import 'package:ai_chat_mobile/features/code_control/presentation/widgets/remote_approval_card.dart';
import 'package:ai_chat_mobile/features/code_control/providers/code_control_provider.dart';

void main() {
  group('ERJ Code 远程控制面模型与状态机归约测试', () {
    test('CodeControlOverviewModel 反序列化完整载荷', () {
      final overview = CodeControlOverviewModel.fromJson({
        'devices': [
          {
            'id': 'dev-1',
            'deviceKey': 'win-pc',
            'deviceName': 'WORKSTATION-WIN11',
            'platform': 'win32',
            'appVersion': '0.3.4',
            'activeWorkspace': 'D:\\repo',
            'isOnline': true,
            'imNotifyEnabled': true,
            'lastHeartbeatAt': '2026-12-28T01:00:00.000Z',
          },
        ],
        'sessions': [
          {
            'id': 'sess-1',
            'deviceId': 'dev-1',
            'deviceName': 'WORKSTATION-WIN11',
            'isDeviceOnline': true,
            'remoteSessionId': 'local-1',
            'shortCode': 'Q8W3',
            'title': '实现远程控制面',
            'workspaceRoot': 'D:\\repo',
            'projectName': 'aiChatNode',
            'isSshRemote': true,
            'mode': 'agent',
            'modelId': 'deepseek-v4.1',
            'status': 'running',
            'currentStep': 4,
            'summaryPayload': {
              'latestSummary': '已完成建表迁移',
              'changedFiles': [
                {'path': 'src/app.module.ts', 'additions': 12, 'deletions': 2},
              ],
              'backgroundTasks': [
                {
                  'taskId': 't-1',
                  'command': 'npm run test',
                  'status': 'running',
                  'isDaemon': false,
                  'durationMs': 3500,
                },
              ],
              'terminalTail': 'PASS 89/89',
              'totalTokens': 2450,
            },
          },
        ],
        'pendingApprovals': [
          {
            'id': 'appr-1',
            'deviceId': 'dev-1',
            'sessionRecordId': 'sess-1',
            'remoteSessionId': 'local-1',
            'shortCode': 'K7M2',
            'approvalType': 'tool',
            'toolName': 'run_command',
            'title': '执行数据库迁移',
            'projectName': 'aiChatNode',
            'deviceName': 'WORKSTATION-WIN11',
            'riskLevel': 'high',
            'riskReason': '会修改表结构',
            'payload': {'command': 'npm run migration:run'},
            'status': 'pending',
          },
        ],
        'imTargets': [],
      });

      expect(overview.devices.first.isOnline, isTrue);
      expect(overview.sessions.first.isSshRemote, isTrue);
      expect(overview.sessions.first.totalAdditions, 12);
      expect(overview.sessions.first.totalDeletions, 2);
      expect(overview.pendingApprovals.first.shortCode, 'K7M2');
    });

    test('applyCodeControlSseEvent 正确归约设备、会话与审批状态', () {
      var state = const CodeControlState();
      state = applyCodeControlSseEvent(state, {
        'type': 'device_updated',
        'data': {
          'id': 'dev-1',
          'deviceKey': 'win-pc',
          'deviceName': 'WIN-DEV',
          'isOnline': true,
        },
      });
      expect(state.onlineDeviceCount, 1);

      state = applyCodeControlSseEvent(state, {
        'type': 'session_updated',
        'data': {
          'id': 'sess-1',
          'deviceId': 'dev-1',
          'shortCode': 'Q8W3',
          'title': '迁移任务',
          'status': 'awaiting_tool_approval',
        },
      });
      expect(state.runningSessionCount, 1);

      state = applyCodeControlSseEvent(state, {
        'type': 'approval_updated',
        'data': {
          'id': 'appr-1',
          'sessionRecordId': 'sess-1',
          'shortCode': 'K7M2',
          'approvalType': 'tool',
          'title': '执行命令',
          'status': 'pending',
        },
      });
      expect(state.pendingApprovalCount, 1);

      state = applyCodeControlSseEvent(state, {
        'type': 'approval_updated',
        'data': {
          'id': 'appr-1',
          'sessionRecordId': 'sess-1',
          'shortCode': 'K7M2',
          'approvalType': 'tool',
          'title': '执行命令',
          'status': 'approved',
        },
      });
      expect(state.pendingApprovalCount, 0);
    });

    test('syncSessionDetail 在深链直达时同步会话与待批队列至全局状态', () {
      final storage = SecureStorageService();
      final notifier = CodeControlNotifier(
        CodeControlRepository(DioClient(storageService: storage)),
      );
      addTearDown(notifier.dispose);

      notifier.syncSessionDetail(
        const CodeSessionDetailModel(
          session: RemoteCodingSessionModel(
            id: 'sess-deep-1',
            deviceId: 'dev-1',
            deviceName: 'WIN11-DEV',
            isDeviceOnline: true,
            remoteSessionId: 'local-deep-1',
            shortCode: 'M9K4',
            title: '深链直达会话',
            workspaceRoot: 'D:\\repo',
            projectName: 'aiChatMobile',
            isSshRemote: false,
            mode: 'plan',
            modelId: 'deepseek-v4.1',
            status: 'awaiting_plan_approval',
            currentStep: 2,
          ),
          approvals: [
            RemoteApprovalModel(
              id: 'appr-deep-pending',
              deviceId: 'dev-1',
              sessionRecordId: 'sess-deep-1',
              remoteSessionId: 'local-deep-1',
              shortCode: 'P8T3',
              approvalType: 'plan',
              title: '深链待批蓝图',
              projectName: 'aiChatMobile',
              deviceName: 'WIN11-DEV',
              riskLevel: 'medium',
              payload: {},
              status: 'pending',
            ),
            RemoteApprovalModel(
              id: 'appr-deep-done',
              deviceId: 'dev-1',
              sessionRecordId: 'sess-deep-1',
              remoteSessionId: 'local-deep-1',
              shortCode: 'H3R7',
              approvalType: 'tool',
              title: '历史已批准工具',
              projectName: 'aiChatMobile',
              deviceName: 'WIN11-DEV',
              riskLevel: 'low',
              payload: {},
              status: 'approved',
            ),
          ],
        ),
      );

      expect(notifier.state.sessions.single.id, 'sess-deep-1');
      expect(notifier.state.pendingApprovalCount, 1);
      expect(notifier.state.pendingApprovals.single.id, 'appr-deep-pending');
    });
  });

  group('RemoteApprovalCard 与 ChatTopHeader 组件交互及 44px 触控热区测试', () {
    testWidgets('工具审批与蓝图审批（含直接驳回与补充修订）回调正常且零溢出', (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      bool approved = false;
      bool rejected = false;
      bool planRejected = false;
      String? revisionNote;

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              padding: const EdgeInsets.all(16.0),
              child: Column(
                children: [
                  RemoteApprovalCard(
                    approval: const RemoteApprovalModel(
                      id: 'appr-tool',
                      deviceId: 'd1',
                      sessionRecordId: 's1',
                      remoteSessionId: 'r1',
                      shortCode: 'K7M2',
                      approvalType: 'tool',
                      toolName: 'run_command',
                      title: '执行数据库迁移脚本',
                      projectName: 'aiChatNode',
                      deviceName: 'WIN11-DEV',
                      riskLevel: 'high',
                      riskReason: '修改表结构需要人工授权',
                      payload: {'command': 'npm run migration:run'},
                      status: 'pending',
                    ),
                    isSubmitting: false,
                    onApprove: () => approved = true,
                    onReject: () => rejected = true,
                  ),
                  const SizedBox(height: 12.0),
                  RemoteApprovalCard(
                    approval: const RemoteApprovalModel(
                      id: 'appr-plan',
                      deviceId: 'd1',
                      sessionRecordId: 's1',
                      remoteSessionId: 'r1',
                      shortCode: 'P4N9',
                      approvalType: 'plan',
                      title: '控制面分阶段架构蓝图',
                      projectName: 'aiChatNode',
                      deviceName: 'WIN11-DEV',
                      riskLevel: 'medium',
                      payload: {
                        'steps': ['新增五张数据表', '实现 SSE 双流'],
                        'targetFiles': ['src/app.module.ts'],
                        'verificationCommand': 'npm test',
                      },
                      status: 'pending',
                    ),
                    isSubmitting: false,
                    onApprove: () {},
                    onReject: () => planRejected = true,
                    onRequestPlanRevision: (note) => revisionNote = note,
                  ),
                ],
              ),
            ),
          ),
        ),
      );

      expect(tester.takeException(), isNull);
      expect(find.text('#K7M2'), findsOneWidget);
      expect(find.text('#P4N9'), findsOneWidget);

      final planRejectSize = tester.getSize(
        find.widgetWithText(OutlinedButton, '驳回'),
      );
      expect(planRejectSize.width, greaterThanOrEqualTo(44.0));
      expect(planRejectSize.height, greaterThanOrEqualTo(44.0));

      await tester.tap(find.text('批准运行'));
      await tester.pump();
      expect(approved, isTrue);

      await tester.tap(find.text('拒绝执行'));
      await tester.pump();
      expect(rejected, isTrue);

      await tester.tap(find.text('驳回'));
      await tester.pump();
      expect(planRejected, isTrue);

      await tester.tap(find.text('补充修订'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), '请先补齐回滚测试');
      await tester.tap(find.text('发送修订意见'));
      await tester.pumpAndSettle();
      expect(revisionNote, '请先补齐回滚测试');
    });

    testWidgets('ChatTopHeader 待批胶囊满足 >= 44px 移动触控热区且点击回调生效', (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final storage = SecureStorageService();
      final client = DioClient(storageService: storage);

      bool tappedBadge = false;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authProvider.overrideWith(
              (ref) => AuthNotifier(AuthRepository(client), storage),
            ),
            codeControlProvider.overrideWith((ref) {
              final notifier = CodeControlNotifier(
                CodeControlRepository(client),
              );
              notifier.syncSessionDetail(
                const CodeSessionDetailModel(
                  session: RemoteCodingSessionModel(
                    id: 'sess-top-1',
                    deviceId: 'dev-1',
                    deviceName: 'WIN11-DEV',
                    isDeviceOnline: true,
                    remoteSessionId: 'r-top-1',
                    shortCode: 'Q8W3',
                    title: '顶栏角标测试',
                    workspaceRoot: 'D:\\repo',
                    projectName: 'aiChatMobile',
                    isSshRemote: false,
                    mode: 'agent',
                    modelId: 'deepseek-v4.1',
                    status: 'awaiting_tool_approval',
                    currentStep: 1,
                  ),
                  approvals: [
                    RemoteApprovalModel(
                      id: 'appr-top-1',
                      deviceId: 'dev-1',
                      sessionRecordId: 'sess-top-1',
                      remoteSessionId: 'r-top-1',
                      shortCode: 'K7M2',
                      approvalType: 'tool',
                      title: '执行命令',
                      projectName: 'aiChatMobile',
                      deviceName: 'WIN11-DEV',
                      riskLevel: 'high',
                      payload: {},
                      status: 'pending',
                    ),
                  ],
                ),
              );
              return notifier;
            }),
          ],
          child: MaterialApp(
            home: Scaffold(
              body: ChatTopHeader(
                selectedModel: 'deepseek-v4.1',
                onModelTap: () {},
                onProfileTap: () {},
                onCodeControlTap: () => tappedBadge = true,
              ),
            ),
          ),
        ),
      );

      expect(tester.takeException(), isNull);
      expect(find.text('待批 1'), findsOneWidget);

      final badgeDetector = find
          .ancestor(
            of: find.text('待批 1'),
            matching: find.byType(GestureDetector),
          )
          .first;
      final hitSize = tester.getSize(badgeDetector);
      expect(hitSize.width, greaterThanOrEqualTo(44.0));
      expect(hitSize.height, greaterThanOrEqualTo(44.0));

      await tester.tap(badgeDetector);
      await tester.pump();
      expect(tappedBadge, isTrue);
    });
  });
}
