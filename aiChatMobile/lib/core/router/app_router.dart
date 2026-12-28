import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/auth/presentation/login_page.dart';
import '../../features/auth/presentation/register_page.dart';
import '../../features/auth/providers/auth_provider.dart';
import '../../features/chat/presentation/chat_page.dart';
import '../../features/history/presentation/history_page.dart';
import '../../features/video/presentation/video_page.dart';
import '../../features/voice/presentation/voice_page.dart';
import '../../features/explore/presentation/explore_page.dart';
import '../../features/profile/presentation/profile_page.dart';
import '../../features/knowledge_base/presentation/knowledge_base_list_page.dart';
import '../../features/knowledge_base/presentation/knowledge_base_detail_page.dart';
import '../../features/memory/presentation/memory_vault_page.dart';
import '../../features/orchestration/presentation/channel_console_page.dart';
import '../../features/orchestration/presentation/trace_center_page.dart';
import '../../features/orchestration/presentation/trace_detail_page.dart';
import '../../features/orchestration/presentation/workflow_directory_page.dart';
import '../../features/code_control/presentation/code_control_hub_page.dart';
import '../../features/code_control/presentation/code_session_detail_page.dart';
import '../../features/code_control/providers/code_control_provider.dart';
import '../../features/chat/providers/chat_provider.dart';
import '../../features/knowledge_base/providers/knowledge_base_providers.dart';
import '../../features/memory/providers/memory_providers.dart';
import '../../shared/widgets/animated_branch_fade.dart';
import '../../shared/widgets/floating_glass_nav_bar.dart';

final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>();

/// 路由监听器：桥接 Riverpod 认证状态与 GoRouter 的 refreshListenable 机制，并在切号时重置未直接监听 authProvider 的全局状态
class RouterNotifier extends ChangeNotifier {
  final Ref _ref;

  RouterNotifier(this._ref) {
    _ref.listen<AuthState>(
      authProvider,
      (_, __) => notifyListeners(),
    );
    _ref.listen<String?>(
      authProvider.select((s) => s.user?.id),
      (prev, next) {
        if (prev != next) {
          _ref.invalidate(knowledgeBasesProvider);
          _ref.invalidate(memoryVaultProvider);
          // 仅在真正切号或登出时重置控制面，避免冷启动 null -> userId 回填时误清已拉取的待批角标
          if (prev != null) {
            _ref.invalidate(codeControlProvider);
          }
        }
      },
    );
  }
}

final routerNotifierProvider = Provider<RouterNotifier>((ref) {
  final notifier = RouterNotifier(ref);
  ref.onDispose(notifier.dispose);
  return notifier;
});

final routerProvider = Provider<GoRouter>((ref) {
  final notifier = ref.watch(routerNotifierProvider);

  return GoRouter(
    navigatorKey: rootNavigatorKey,
    refreshListenable: notifier,
    initialLocation: '/chat',
    redirect: (context, state) {
      final authState = ref.read(authProvider);
      final isAuthRoute =
          state.uri.path == '/login' || state.uri.path == '/register';

      if (authState.status == AuthStatus.initial || authState.status == AuthStatus.loading) {
        return null;
      }

      if (!authState.isAuthenticated) {
        return isAuthRoute ? null : '/login';
      }

      if (isAuthRoute) {
        return '/chat';
      }

      return null;
    },
    routes: [
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginPage(),
      ),
      GoRoute(
        path: '/register',
        pageBuilder: (context, state) => CustomTransitionPage<void>(
          key: state.pageKey,
          transitionDuration: const Duration(milliseconds: 220),
          reverseTransitionDuration: const Duration(milliseconds: 180),
          child: const RegisterPage(),
          transitionsBuilder: (context, animation, secondaryAnimation, child) {
            final curved = CurvedAnimation(
              parent: animation,
              curve: Curves.easeOutCubic,
            );
            return FadeTransition(
              opacity: curved,
              child: SlideTransition(
                position: Tween<Offset>(
                  begin: const Offset(0, 0.04),
                  end: Offset.zero,
                ).animate(curved),
                child: child,
              ),
            );
          },
        ),
      ),
      GoRoute(
        path: '/profile',
        builder: (context, state) => const ProfilePage(),
      ),
      GoRoute(
        path: '/knowledge-base',
        builder: (context, state) => const KnowledgeBaseListPage(),
      ),
      GoRoute(
        path: '/knowledge-base/:id',
        builder: (context, state) {
          final id = state.pathParameters['id'] ?? '';
          return KnowledgeBaseDetailPage(knowledgeBaseId: id);
        },
      ),
      GoRoute(
        path: '/memory-vault',
        builder: (context, state) => const MemoryVaultPage(),
      ),
      GoRoute(
        path: '/workflows',
        builder: (context, state) => const WorkflowDirectoryPage(),
      ),
      GoRoute(
        path: '/traces',
        builder: (context, state) => const TraceCenterPage(),
      ),
      GoRoute(
        path: '/traces/:traceId',
        builder: (context, state) {
          final traceId = state.pathParameters['traceId'] ?? '';
          return TraceDetailPage(traceId: traceId);
        },
      ),
      GoRoute(
        path: '/channels',
        builder: (context, state) => const ChannelConsolePage(),
      ),
      GoRoute(
        path: '/code-control',
        builder: (context, state) => const CodeControlHubPage(),
      ),
      GoRoute(
        path: '/code-control/sessions/:id',
        builder: (context, state) {
          final id = state.pathParameters['id'] ?? '';
          return CodeSessionDetailPage(sessionId: id);
        },
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) {
          return Scaffold(
            body: Stack(
              children: [
                Positioned.fill(
                  child: AnimatedBranchFade(
                    currentIndex: navigationShell.currentIndex,
                    child: navigationShell,
                  ),
                ),
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: 0,
                  child: FloatingGlassNavBar(
                    currentIndex: navigationShell.currentIndex,
                    onTabSelected: (index) {
                      if (index == navigationShell.currentIndex) {
                        // 重复点击当前已激活的 Tab
                        if (index == 0) {
                          ref.read(chatScrollToBottomTriggerProvider.notifier).state++;
                        }
                      } else {
                        navigationShell.goBranch(
                          index,
                          initialLocation: index == navigationShell.currentIndex,
                        );
                      }
                    },
                  ),
                ),
              ],
            ),
          );
        },
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/chat',
                builder: (context, state) => const ChatPage(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/history',
                builder: (context, state) => const HistoryPage(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/video',
                builder: (context, state) => const VideoPage(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/voice',
                builder: (context, state) => const VoicePage(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/explore',
                builder: (context, state) => const ExplorePage(),
              ),
            ],
          ),
        ],
      ),
    ],
  );
});
