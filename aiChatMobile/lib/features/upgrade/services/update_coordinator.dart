import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shorebird_code_push/shorebird_code_push.dart';
import '../../../core/constants/api_constants.dart';
import '../../../core/router/app_router.dart';
import '../presentation/patch_ready_dialog.dart';
import '../presentation/upgrade_dialog.dart';
import 'shorebird_update_service.dart';
import 'upgrade_service.dart';

final updateCoordinatorProvider = Provider<UpdateCoordinator>((ref) {
  final shorebirdService = ref.watch(shorebirdUpdateServiceProvider);
  final fullUpgradeService = UpgradeService();
  return UpdateCoordinator(
    shorebirdService,
    fullUpgradeService,
    rootNavigatorKey,
    onPatchStateChanged: () => ref.invalidate(shorebirdPatchInfoProvider),
  );
});

/// 双轨更新检查结果（供启动静默巡检与手动检查更新共用）
enum UpdateCheckOutcome {
  patchRestartRequired,
  patchDownloadedRestartRequired,
  fullUpgradePrompted,
  alreadyLatest,
  failed,
}

/// 双轨更新协同管理器 (Shorebird 代码级热补丁 + 全量 APK 升级)
class UpdateCoordinator {
  final ShorebirdUpdateService _shorebirdService;
  final UpgradeService _fullUpgradeService;
  final GlobalKey<NavigatorState> _navigatorKey;
  final VoidCallback? _onPatchStateChanged;

  Future<UpdateCheckOutcome>? _inFlightCheck;

  UpdateCoordinator(
    this._shorebirdService,
    this._fullUpgradeService,
    this._navigatorKey, {
    VoidCallback? onPatchStateChanged,
  }) : _onPatchStateChanged = onPatchStateChanged;

  /// 执行双轨更新巡检：优先静默下载热补丁，次选全量 APK 升级（具备并发去重锁）
  Future<UpdateCheckOutcome> checkForUpdates({
    String currentVersion = ApiConstants.appVersion,
  }) {
    final existing = _inFlightCheck;
    if (existing != null) return existing;

    final future = _performCheck(currentVersion: currentVersion);
    _inFlightCheck = future;
    future.whenComplete(() {
      if (identical(_inFlightCheck, future)) {
        _inFlightCheck = null;
      }
    });
    return future;
  }

  Future<UpdateCheckOutcome> _performCheck({
    required String currentVersion,
  }) async {
    if (_shorebirdService.isAvailable) {
      final status = await _shorebirdService.checkUpdateStatus();

      if (status == UpdateStatus.restartRequired) {
        final patchNumber = await _shorebirdService.getNextPatchNumber() ??
            await _shorebirdService.getCurrentPatchNumber();
        _onPatchStateChanged?.call();
        final context = _navigatorKey.currentContext;
        if (context != null && context.mounted) {
          unawaited(
            PatchReadyDialog.show(
              context,
              patchNumber: patchNumber,
              onRestart: () => _shorebirdService.restartApp(),
            ),
          );
        }
        return UpdateCheckOutcome.patchRestartRequired;
      }

      if (status == UpdateStatus.outdated) {
        final success = await _shorebirdService.downloadAndInstallPatch();
        if (success) {
          final nextPatchNumber =
              await _shorebirdService.getNextPatchNumber() ??
                  await _shorebirdService.getCurrentPatchNumber();
          _onPatchStateChanged?.call();
          final context = _navigatorKey.currentContext;
          if (context != null && context.mounted) {
            unawaited(
              PatchReadyDialog.show(
                context,
                patchNumber: nextPatchNumber,
                onRestart: () => _shorebirdService.restartApp(),
              ),
            );
          }
          return UpdateCheckOutcome.patchDownloadedRestartRequired;
        }
      }
    }

    final versionInfo = await _fullUpgradeService.checkUpdate(
      currentVersion: currentVersion,
    );

    if (versionInfo == null) {
      return UpdateCheckOutcome.failed;
    }

    if (versionInfo.hasUpdate) {
      final context = _navigatorKey.currentContext;
      if (context != null && context.mounted) {
        unawaited(UpgradeDialog.show(context, versionInfo));
      }
      return UpdateCheckOutcome.fullUpgradePrompted;
    }

    return UpdateCheckOutcome.alreadyLatest;
  }
}
