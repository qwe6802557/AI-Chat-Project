import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shorebird_code_push/shorebird_code_push.dart';
import 'package:ai_chat_mobile/features/profile/presentation/profile_page.dart';
import 'package:ai_chat_mobile/features/upgrade/domain/app_version_model.dart';
import 'package:ai_chat_mobile/features/upgrade/presentation/patch_ready_dialog.dart';
import 'package:ai_chat_mobile/features/upgrade/services/shorebird_update_service.dart';
import 'package:ai_chat_mobile/features/upgrade/services/upgrade_service.dart';
import 'package:ai_chat_mobile/features/upgrade/services/update_coordinator.dart';

class _FakeShorebirdUpdater implements ShorebirdUpdater {
  final bool _available;
  final UpdateStatus _status;
  final Patch? _currentPatch;
  Patch? _nextPatch;
  final List<Patch?> _nextPatchSequence;
  int _readNextCalls = 0;
  int checkCalls = 0;

  _FakeShorebirdUpdater({
    bool available = false,
    UpdateStatus status = UpdateStatus.unavailable,
    Patch? currentPatch,
    Patch? nextPatch,
    List<Patch?> nextPatchSequence = const [],
  })  : _available = available,
        _status = status,
        _currentPatch = currentPatch,
        _nextPatch = nextPatch,
        _nextPatchSequence = nextPatchSequence;

  @override
  bool get isAvailable => _available;

  @override
  Future<UpdateStatus> checkForUpdate({UpdateTrack? track}) async {
    checkCalls++;
    return _status;
  }

  @override
  Future<Patch?> readCurrentPatch() async => _currentPatch;

  @override
  Future<Patch?> readNextPatch() async {
    if (_readNextCalls < _nextPatchSequence.length) {
      final value = _nextPatchSequence[_readNextCalls];
      _readNextCalls++;
      _nextPatch = value;
      return value;
    }
    return _nextPatch;
  }

  @override
  Future<void> update({UpdateTrack? track}) async {
    // 模拟 SHOREBIRD_UPDATE_IN_PROGRESS：update() 立即返回，后台下载稍后完成
  }
}

class _FakeNoUpgradeService extends UpgradeService {
  int checkCalls = 0;

  @override
  Future<AppVersionInfo?> checkUpdate({String currentVersion = '1.4.1'}) async {
    checkCalls++;
    return AppVersionInfo(
      latestVersion: currentVersion,
      latestVersionCode: 17,
      minSupportedVersion: '1.0.0',
      downloadUrl: '',
      packageSize: '25.5 MB',
      releaseNotes: const [],
      forceUpdate: false,
      hasUpdate: false,
      currentVersion: currentVersion,
      publishedAt: '',
    );
  }
}

void main() {
  group('ShorebirdUpdateService Tests', () {
    test('当 ShorebirdUpdater 不可用时返回 unavailable 状态', () async {
      final fakeUpdater = _FakeShorebirdUpdater(available: false);
      final service = ShorebirdUpdateService(fakeUpdater);

      expect(service.isAvailable, isFalse);
      final status = await service.checkUpdateStatus();
      expect(status, equals(UpdateStatus.unavailable));
    });

    test('当 ShorebirdUpdater 可用时返回真实检测状态', () async {
      final fakeUpdater = _FakeShorebirdUpdater(
        available: true,
        status: UpdateStatus.outdated,
      );
      final service = ShorebirdUpdateService(fakeUpdater);

      expect(service.isAvailable, isTrue);
      final status = await service.checkUpdateStatus();
      expect(status, equals(UpdateStatus.outdated));
    });

    test('遇后台 auto_update 并发下载时轮询等待 readNextPatch 落盘并返回 true', () async {
      // 第1次 preNext=null, 第2次 immediateNext=null, 第3次轮询得到 Patch #2
      final fakeUpdater = _FakeShorebirdUpdater(
        available: true,
        status: UpdateStatus.outdated,
        currentPatch: const Patch(number: 1),
        nextPatchSequence: const [null, null, Patch(number: 2)],
      );
      final service = ShorebirdUpdateService(
        fakeUpdater,
        pollInterval: const Duration(milliseconds: 5),
        maxWait: const Duration(milliseconds: 200),
      );

      final success = await service.downloadAndInstallPatch();
      expect(success, isTrue);
      expect(await service.getNextPatchNumber(), 2);
    });

    test('若后台 auto_update 已提前下载完新补丁则立即返回 true', () async {
      final fakeUpdater = _FakeShorebirdUpdater(
        available: true,
        status: UpdateStatus.outdated,
        currentPatch: const Patch(number: 1),
        nextPatch: const Patch(number: 2),
      );
      final service = ShorebirdUpdateService(fakeUpdater);

      final success = await service.downloadAndInstallPatch();
      expect(success, isTrue);
    });
  });

  group('UpdateCoordinator Initialization & GoRouter Tests', () {
    test('UpdateCoordinator 成功实例化并持有必要依赖', () {
      final fakeUpdater = _FakeShorebirdUpdater();
      final shorebirdService = ShorebirdUpdateService(fakeUpdater);
      final fullUpgradeService = UpgradeService();
      final navKey = GlobalKey<NavigatorState>();

      final coordinator = UpdateCoordinator(
        shorebirdService,
        fullUpgradeService,
        navKey,
      );

      expect(coordinator, isNotNull);
    });

    testWidgets('GoRouter 挂载下检测到 Patch #2 就绪时弹出 PatchReadyDialog 且并发调用去重', (
      tester,
    ) async {
      final navKey = GlobalKey<NavigatorState>();
      final fakeUpdater = _FakeShorebirdUpdater(
        available: true,
        status: UpdateStatus.outdated,
        currentPatch: const Patch(number: 1),
        nextPatchSequence: const [null, null, Patch(number: 2)],
      );
      final shorebirdService = ShorebirdUpdateService(
        fakeUpdater,
        pollInterval: const Duration(milliseconds: 5),
        maxWait: const Duration(milliseconds: 200),
      );
      final fakeUpgrade = _FakeNoUpgradeService();
      var patchInvalidated = 0;

      final coordinator = UpdateCoordinator(
        shorebirdService,
        fakeUpgrade,
        navKey,
        onPatchStateChanged: () => patchInvalidated++,
      );

      final router = GoRouter(
        navigatorKey: navKey,
        initialLocation: '/',
        routes: [
          GoRoute(
            path: '/',
            builder: (context, state) => const Scaffold(body: Text('Home')),
          ),
        ],
      );
      addTearDown(router.dispose);

      await tester.pumpWidget(MaterialApp.router(routerConfig: router));
      await tester.pumpAndSettle();

      // 并发触发两次 checkForUpdates，应命中防重入锁仅检测一次，并推进 FakeAsync 时钟完成轮询
      final resultsFuture = Future.wait([
        coordinator.checkForUpdates(currentVersion: '1.4.1'),
        coordinator.checkForUpdates(currentVersion: '1.4.1'),
      ]);
      await tester.pump(const Duration(milliseconds: 10));
      await tester.pump(const Duration(milliseconds: 10));
      final results = await resultsFuture;
      await tester.pumpAndSettle();

      expect(results, [
        UpdateCheckOutcome.patchDownloadedRestartRequired,
        UpdateCheckOutcome.patchDownloadedRestartRequired,
      ]);
      expect(fakeUpdater.checkCalls, 1);
      expect(fakeUpgrade.checkCalls, 0);
      expect(patchInvalidated, 1);
      expect(find.byType(PatchReadyDialog), findsOneWidget);
      expect(find.text('Patch #2'), findsOneWidget);
    });

    testWidgets('ProfilePage 展示当前生效与待重启生效的 Shorebird Patch 编号', (
      tester,
    ) async {
      SharedPreferences.setMockInitialValues({});
      final fakeUpdater = _FakeShorebirdUpdater(
        available: true,
        status: UpdateStatus.restartRequired,
        currentPatch: const Patch(number: 1),
        nextPatch: const Patch(number: 2),
      );
      final service = ShorebirdUpdateService(fakeUpdater);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            shorebirdUpdateServiceProvider.overrideWithValue(service),
          ],
          child: const MaterialApp(home: ProfilePage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Patch #1'), findsOneWidget);
      expect(find.textContaining('新补丁 #2 已就绪，重启后自动生效'), findsOneWidget);
    });
  });
}
