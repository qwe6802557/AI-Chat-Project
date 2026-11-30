import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shorebird_code_push/shorebird_code_push.dart';
import 'package:ai_chat_mobile/features/upgrade/domain/app_version_model.dart';
import 'package:ai_chat_mobile/features/upgrade/presentation/patch_ready_dialog.dart';
import 'package:ai_chat_mobile/features/upgrade/presentation/upgrade_dialog.dart';
import 'package:ai_chat_mobile/features/upgrade/services/shorebird_update_service.dart';
import 'package:ai_chat_mobile/features/upgrade/services/update_coordinator.dart';
import 'package:ai_chat_mobile/features/upgrade/services/upgrade_service.dart';

class _FakeShorebirdUpdateService extends ShorebirdUpdateService {
  final bool available;
  final UpdateStatus updateStatus;
  final bool downloadSuccess;
  final int? patchNum;

  _FakeShorebirdUpdateService({
    this.available = false,
    this.updateStatus = UpdateStatus.upToDate,
    this.downloadSuccess = false,
    this.patchNum,
  }) : super(ShorebirdUpdater());

  @override
  bool get isAvailable => available;

  @override
  Future<UpdateStatus> checkUpdateStatus() async => updateStatus;

  @override
  Future<bool> downloadAndInstallPatch() async => downloadSuccess;

  @override
  Future<int?> getCurrentPatchNumber() async => patchNum;
}

class _FakeUpgradeService extends UpgradeService {
  final AppVersionInfo? result;
  int checkCalls = 0;

  _FakeUpgradeService(this.result);

  @override
  Future<AppVersionInfo?> checkUpdate({String currentVersion = '1.4.1'}) async {
    checkCalls++;
    return result;
  }
}

void main() {
  group('AppVersionInfo Model Tests', () {
    test('正确解析后端下发的升级信息与更新日志', () {
      final json = {
        'latestVersion': '1.0.1',
        'latestVersionCode': 2,
        'minSupportedVersion': '1.0.0',
        'downloadUrl': 'https://aichat.yanggenbwebsite.site/downloads/aichat-latest.apk',
        'packageSize': '45.2 MB',
        'releaseNotes': [
          '移动端全链路打通联网搜索功能',
          '优化深色玻璃态UI',
        ],
        'forceUpdate': false,
        'hasUpdate': true,
        'currentVersion': '1.0.0',
        'publishedAt': '2026-10-09T08:00:00.000Z',
      };

      final info = AppVersionInfo.fromJson(json);

      expect(info.latestVersion, equals('1.0.1'));
      expect(info.latestVersionCode, equals(2));
      expect(info.downloadUrl, contains('aichat-latest.apk'));
      expect(info.hasUpdate, isTrue);
      expect(info.forceUpdate, isFalse);
      expect(info.releaseNotes.length, equals(2));
      expect(info.releaseNotes.first, contains('联网搜索'));
    });

    test('正确解析嵌套在 data 字段中的升级信息', () {
      final wrappedJson = {
        'code': 0,
        'message': '操作成功',
        'data': {
          'latestVersion': '1.1.0',
          'latestVersionCode': 2,
          'hasUpdate': true,
          'downloadUrl': 'https://aichat.yanggenbwebsite.site/downloads/aichat-latest.apk',
        },
      };

      final info = AppVersionInfo.fromJson(wrappedJson);

      expect(info.latestVersion, equals('1.1.0'));
      expect(info.hasUpdate, isTrue);
    });

    testWidgets('UpgradeDialog 渲染单独一行的安装权限引导文字', (tester) async {
      final info = AppVersionInfo(
        latestVersion: '1.2.0',
        latestVersionCode: 3,
        minSupportedVersion: '1.0.0',
        downloadUrl: 'https://aichat.yanggenbwebsite.site/downloads/aichat-latest.apk',
        packageSize: '55.1 MB',
        releaseNotes: ['修复实时秒数', '增加安装权限引导'],
        forceUpdate: false,
        hasUpdate: true,
        currentVersion: '1.1.0',
        publishedAt: '2026-10-13T10:00:00.000Z',
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: UpgradeDialog(versionInfo: info),
          ),
        ),
      );

      expect(find.textContaining('未开启安装权限？点击去开启安装权限'), findsOneWidget);
      expect(find.textContaining('立即升级 (应用内直接下载)'), findsOneWidget);
    });

    testWidgets('UpgradeDialog.show 具备防重入互斥机制，并发调用仅弹窗一次', (tester) async {
      final info = AppVersionInfo(
        latestVersion: '1.2.0',
        latestVersionCode: 3,
        minSupportedVersion: '1.0.0',
        downloadUrl: 'https://aichat.yanggenbwebsite.site/downloads/aichat-latest.apk',
        packageSize: '18.6 MB',
        releaseNotes: ['防重入测试'],
        forceUpdate: false,
        hasUpdate: true,
        currentVersion: '1.1.0',
        publishedAt: '2026-10-13T10:00:00.000Z',
      );

      late BuildContext testContext;

      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (ctx) {
              testContext = ctx;
              return const Scaffold(body: SizedBox());
            },
          ),
        ),
      );

      // 并发触发两次 show，第二批调用将被静态锁直接拦截
      UpgradeDialog.show(testContext, info);
      UpgradeDialog.show(testContext, info);
      await tester.pumpAndSettle();

      expect(find.byType(UpgradeDialog), findsOneWidget);
    });
  });

  group('UpdateCoordinator 双轨协同测试', () {
    testWidgets('Shorebird 有新补丁并下载成功时优先弹出 PatchReadyDialog 且不触发全量检测', (
      tester,
    ) async {
      final navKey = GlobalKey<NavigatorState>();
      await tester.pumpWidget(
        MaterialApp(
          navigatorKey: navKey,
          home: const Scaffold(body: SizedBox()),
        ),
      );

      final fakeShorebird = _FakeShorebirdUpdateService(
        available: true,
        updateStatus: UpdateStatus.outdated,
        downloadSuccess: true,
        patchNum: 2,
      );
      final fakeUpgrade = _FakeUpgradeService(null);
      final coordinator = UpdateCoordinator(fakeShorebird, fakeUpgrade, navKey);

      final outcome = await coordinator.checkForUpdates(currentVersion: '1.4.1');
      await tester.pumpAndSettle();

      expect(outcome, UpdateCheckOutcome.patchDownloadedRestartRequired);
      expect(fakeUpgrade.checkCalls, 0);
      expect(find.byType(PatchReadyDialog), findsOneWidget);
    });

    testWidgets('无热补丁但服务端有新 APK 版本时返回 fullUpgradePrompted 并弹窗', (
      tester,
    ) async {
      final navKey = GlobalKey<NavigatorState>();
      await tester.pumpWidget(
        MaterialApp(
          navigatorKey: navKey,
          home: const Scaffold(body: SizedBox()),
        ),
      );

      final fakeShorebird = _FakeShorebirdUpdateService(available: false);
      final fakeUpgrade = _FakeUpgradeService(
        const AppVersionInfo(
          latestVersion: '1.4.1',
          latestVersionCode: 17,
          minSupportedVersion: '1.0.0',
          downloadUrl: 'https://aichat.yanggenbwebsite.site/downloads/aichat-latest.apk',
          packageSize: '21.9 MB',
          releaseNotes: ['新增注册页面'],
          forceUpdate: false,
          hasUpdate: true,
          currentVersion: '1.4.0',
          publishedAt: '2026-11-30T23:20:00.000Z',
        ),
      );
      final coordinator = UpdateCoordinator(fakeShorebird, fakeUpgrade, navKey);

      final outcome = await coordinator.checkForUpdates(currentVersion: '1.4.0');
      await tester.pumpAndSettle();

      expect(outcome, UpdateCheckOutcome.fullUpgradePrompted);
      expect(fakeUpgrade.checkCalls, 1);
      expect(find.byType(UpgradeDialog), findsOneWidget);
    });

    test('双轨均无更新与网络失败时分别返回 alreadyLatest 与 failed', () async {
      final navKey = GlobalKey<NavigatorState>();
      final fakeShorebird = _FakeShorebirdUpdateService(available: false);

      final latestCoordinator = UpdateCoordinator(
        fakeShorebird,
        _FakeUpgradeService(
          const AppVersionInfo(
            latestVersion: '1.4.1',
            latestVersionCode: 17,
            minSupportedVersion: '1.0.0',
            downloadUrl: '',
            packageSize: '21.9 MB',
            releaseNotes: [],
            forceUpdate: false,
            hasUpdate: false,
            currentVersion: '1.4.1',
            publishedAt: '',
          ),
        ),
        navKey,
      );
      expect(
        await latestCoordinator.checkForUpdates(currentVersion: '1.4.1'),
        UpdateCheckOutcome.alreadyLatest,
      );

      final failedCoordinator = UpdateCoordinator(
        fakeShorebird,
        _FakeUpgradeService(null),
        navKey,
      );
      expect(
        await failedCoordinator.checkForUpdates(currentVersion: '1.4.1'),
        UpdateCheckOutcome.failed,
      );
    });
  });
}
