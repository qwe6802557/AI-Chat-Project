import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/router/app_router.dart';
import 'core/theme/stitch_theme.dart';

import 'core/storage/hive_storage_service.dart';
import 'features/upgrade/services/update_coordinator.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final hiveStorageService = HiveStorageService();
  await hiveStorageService.init();

  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.dark,
      systemNavigationBarColor: Colors.transparent,
      systemNavigationBarIconBrightness: Brightness.dark,
    ),
  );

  runApp(
    ProviderScope(
      overrides: [
        hiveStorageServiceProvider.overrideWithValue(hiveStorageService),
      ],
      child: const AiChatMobileApp(),
    ),
  );
}

/// AI-Chat 移动端主应用组件
class AiChatMobileApp extends ConsumerStatefulWidget {
  const AiChatMobileApp({super.key});

  @override
  ConsumerState<AiChatMobileApp> createState() => _AiChatMobileAppState();
}

class _AiChatMobileAppState extends ConsumerState<AiChatMobileApp>
    with WidgetsBindingObserver {
  DateTime? _lastUpdateCheckAt;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      Future.delayed(const Duration(milliseconds: 1500), () {
        if (!mounted) return;
        _triggerSilentUpdateCheck();
      });
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      final last = _lastUpdateCheckAt;
      if (last == null ||
          DateTime.now().difference(last) >= const Duration(minutes: 2)) {
        _triggerSilentUpdateCheck();
      }
    }
  }

  void _triggerSilentUpdateCheck() {
    _lastUpdateCheckAt = DateTime.now();
    ref.read(updateCoordinatorProvider).checkForUpdates();
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(routerProvider);

    return MaterialApp.router(
      title: 'ERJ Chat',
      debugShowCheckedModeBanner: false,
      theme: StitchTheme.lightTheme,
      routerConfig: router,
    );
  }
}
