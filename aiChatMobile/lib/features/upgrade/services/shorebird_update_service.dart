import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:restart_app/restart_app.dart';
import 'package:shorebird_code_push/shorebird_code_push.dart';

/// 当前运行与待生效的 Shorebird 补丁编号快照
typedef ShorebirdPatchInfo = ({int? current, int? next});

final shorebirdUpdateServiceProvider = Provider<ShorebirdUpdateService>((ref) {
  return ShorebirdUpdateService(ShorebirdUpdater());
});

/// 供 UI 实时展示当前已生效及待重启生效的 Shorebird 补丁编号
final shorebirdPatchInfoProvider =
    FutureProvider.autoDispose<ShorebirdPatchInfo>((ref) async {
  final service = ref.watch(shorebirdUpdateServiceProvider);
  if (!service.isAvailable) return (current: null, next: null);
  final current = await service.getCurrentPatchNumber();
  final next = await service.getNextPatchNumber();
  return (current: current, next: next);
});

/// Shorebird 代码级热更新管理服务
class ShorebirdUpdateService {
  final ShorebirdUpdater _updater;
  final Duration _pollInterval;
  final Duration _maxWait;

  ShorebirdUpdateService(
    this._updater, {
    Duration pollInterval = const Duration(milliseconds: 500),
    Duration maxWait = const Duration(seconds: 15),
  })  : _pollInterval = pollInterval,
        _maxWait = maxWait;

  /// 当前运行环境是否支持 Shorebird 代码热补丁
  bool get isAvailable => _updater.isAvailable;

  /// 获取当前已生效的补丁编号
  Future<int?> getCurrentPatchNumber() async {
    if (!isAvailable) return null;
    try {
      final patch = await _updater.readCurrentPatch();
      return patch?.number;
    } catch (e) {
      debugPrint('[ShorebirdUpdateService] readCurrentPatch error: $e');
      return null;
    }
  }

  /// 获取已下载落盘、待下次重启生效的补丁编号
  Future<int?> getNextPatchNumber() async {
    if (!isAvailable) return null;
    try {
      final patch = await _updater.readNextPatch();
      return patch?.number;
    } catch (e) {
      debugPrint('[ShorebirdUpdateService] readNextPatch error: $e');
      return null;
    }
  }

  /// 检查是否有新补丁可供下载
  Future<UpdateStatus> checkUpdateStatus() async {
    if (!isAvailable) return UpdateStatus.unavailable;
    try {
      return await _updater.checkForUpdate();
    } catch (e) {
      debugPrint('[ShorebirdUpdateService] checkForUpdate error: $e');
      return UpdateStatus.unavailable;
    }
  }

  /// 执行补丁静默下载与安装（兼容原生 auto_update 后台并发下载中的 SHOREBIRD_UPDATE_IN_PROGRESS 状态）
  Future<bool> downloadAndInstallPatch() async {
    if (!isAvailable) return false;
    final currentNumber = await getCurrentPatchNumber();

    // 1. 若后台自动更新已提前完成下载，直接确认就绪
    final preNext = await getNextPatchNumber();
    if (preNext != null && preNext != currentNumber) {
      return true;
    }

    try {
      await _updater.update();
    } catch (e) {
      debugPrint('[ShorebirdUpdateService] update error: $e');
      return false;
    }

    final immediateNext = await getNextPatchNumber();
    if (immediateNext != null && immediateNext != currentNumber) {
      return true;
    }

    // 2. 若原生 auto_update 线程仍在后台下载中，_updater.update() 会立即返回且 readNextPatch 暂为 null，轮询等待落盘
    final stopwatch = Stopwatch()..start();
    while (stopwatch.elapsed < _maxWait) {
      await Future<void>.delayed(_pollInterval);

      final nextNumber = await getNextPatchNumber();
      if (nextNumber != null && nextNumber != currentNumber) {
        return true;
      }

      final latestStatus = await checkUpdateStatus();
      if (latestStatus == UpdateStatus.restartRequired) {
        return true;
      }
      if (latestStatus == UpdateStatus.unavailable) {
        return false;
      }
      if (latestStatus == UpdateStatus.upToDate) {
        final finalNext = await getNextPatchNumber();
        return finalNext != null && finalNext != currentNumber;
      }
    }

    final timedOutNext = await getNextPatchNumber();
    return timedOutNext != null && timedOutNext != currentNumber;
  }

  /// 重启应用以使补丁即刻生效
  Future<bool> restartApp() async {
    final result = await Restart.restartApp();
    return result.success;
  }
}
