import 'dart:convert';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hive_flutter/hive_flutter.dart';
import '../../features/chat/domain/chat_message_model.dart';
import '../../features/chat/domain/chat_session_model.dart';

/// 嵌入式 Hive 离线存储服务（按 userId 分区隔离持久化数据）
class HiveStorageService {
  static const String _sessionsBoxName = 'chat_sessions_box';
  static const String _messagesBoxName = 'chat_messages_box';
  static const String _offlineQueueBoxName = 'offline_queue_box';

  static const String _scopedSessionsPrefix = 'scoped_sessions::';
  static const String _scopedMessagesPrefix = 'scoped_messages::';
  static const String _scopedOfflinePrefix = 'scoped_offline::';

  Box? _sessionsBox;
  Box? _messagesBox;
  Box? _offlineQueueBox;

  String _normalizeScope(String? userId) {
    final trimmed = userId?.trim();
    return (trimmed == null || trimmed.isEmpty) ? 'anonymous' : trimmed;
  }

  String _sessionsKey(String? userId) => '$_scopedSessionsPrefix${_normalizeScope(userId)}';

  String _messagesPrefixForUser(String? userId) =>
      '$_scopedMessagesPrefix${_normalizeScope(userId)}::';

  String _messagesKey(String? userId, String sessionId) =>
      '${_messagesPrefixForUser(userId)}$sessionId';

  String _offlinePrefixForUser(String? userId) =>
      '$_scopedOfflinePrefix${_normalizeScope(userId)}::';

  String _offlineKey(String? userId, String messageId) =>
      '${_offlinePrefixForUser(userId)}$messageId';

  /// 清理早期未按 userId 分桶的全局脏缓存，避免跨账号残留
  Future<void> _purgeLegacyUnscopedEntries() async {
    Future<void> deleteLegacyKeys(Box? box, String requiredPrefix) async {
      if (box == null) return;
      final legacyKeys = box.keys
          .where((k) => k is! String || !k.startsWith(requiredPrefix))
          .toList();
      if (legacyKeys.isNotEmpty) {
        await box.deleteAll(legacyKeys);
      }
    }

    await deleteLegacyKeys(_sessionsBox, _scopedSessionsPrefix);
    await deleteLegacyKeys(_messagesBox, _scopedMessagesPrefix);
    await deleteLegacyKeys(_offlineQueueBox, _scopedOfflinePrefix);
  }

  /// 初始化并挂载本地盒子
  Future<void> init([String? subDir]) async {
    if (subDir != null) {
      Hive.init(subDir);
    } else {
      await Hive.initFlutter();
    }
    _sessionsBox = await Hive.openBox(_sessionsBoxName);
    _messagesBox = await Hive.openBox(_messagesBoxName);
    _offlineQueueBox = await Hive.openBox(_offlineQueueBoxName);
    await _purgeLegacyUnscopedEntries();
  }

  /// 批量缓存指定用户的会话列表
  Future<void> saveSessions(List<ChatSessionModel> sessions, {String? userId}) async {
    if (_sessionsBox == null) return;
    final jsonList = sessions.map((s) => s.toJson()).toList();
    await _sessionsBox!.put(_sessionsKey(userId), jsonEncode(jsonList));
  }

  /// 获取指定用户本地缓存的会话列表
  List<ChatSessionModel> getSessions({String? userId}) {
    if (_sessionsBox == null) return [];
    final raw = _sessionsBox!.get(_sessionsKey(userId));
    if (raw is! String || raw.isEmpty) return [];
    try {
      final decoded = jsonDecode(raw) as List;
      return decoded
          .whereType<Map<String, dynamic>>()
          .map((m) => ChatSessionModel.fromJson(m))
          .toList();
    } catch (_) {
      return [];
    }
  }

  /// 缓存单个会话的消息流（按用户隔离）
  Future<void> saveMessages(
    String sessionId,
    List<ChatMessageModel> messages, {
    String? userId,
  }) async {
    if (_messagesBox == null || sessionId.isEmpty) return;
    final jsonList = messages.map((m) => m.toJson()).toList();
    await _messagesBox!.put(_messagesKey(userId, sessionId), jsonEncode(jsonList));
  }

  /// 获取单个会话的本地历史消息（按用户隔离）
  List<ChatMessageModel> getMessages(String sessionId, {String? userId}) {
    if (_messagesBox == null || sessionId.isEmpty) return [];
    final raw = _messagesBox!.get(_messagesKey(userId, sessionId));
    if (raw is! String || raw.isEmpty) return [];
    try {
      final decoded = jsonDecode(raw) as List;
      return decoded
          .whereType<Map<String, dynamic>>()
          .map((m) => ChatMessageModel.fromJson(m))
          .toList();
    } catch (_) {
      return [];
    }
  }

  /// 移除指定会话的本地消息缓存
  Future<void> deleteMessages(String sessionId, {String? userId}) async {
    if (_messagesBox == null || sessionId.isEmpty) return;
    await _messagesBox!.delete(_messagesKey(userId, sessionId));
  }

  /// 添加离线待发消息到队列（按用户隔离）
  Future<void> enqueueOfflineMessage(ChatMessageModel message, {String? userId}) async {
    if (_offlineQueueBox == null) return;
    await _offlineQueueBox!.put(
      _offlineKey(userId, message.id),
      jsonEncode(message.toJson()),
    );
  }

  /// 获取指定用户离线待发队列中的所有消息
  List<ChatMessageModel> getOfflineQueue({String? userId}) {
    if (_offlineQueueBox == null) return [];
    final prefix = _offlinePrefixForUser(userId);
    final List<ChatMessageModel> list = [];
    for (final key in _offlineQueueBox!.keys) {
      if (key is! String || !key.startsWith(prefix)) continue;
      final raw = _offlineQueueBox!.get(key);
      if (raw is String) {
        try {
          final map = jsonDecode(raw) as Map<String, dynamic>;
          list.add(ChatMessageModel.fromJson(map));
        } catch (_) {}
      }
    }
    list.sort((a, b) => a.createdAt.compareTo(b.createdAt));
    return list;
  }

  /// 从指定用户离线队列中移除消息
  Future<void> dequeueOfflineMessage(String messageId, {String? userId}) async {
    if (_offlineQueueBox == null) return;
    await _offlineQueueBox!.delete(_offlineKey(userId, messageId));
  }

  /// 清理指定账号的离线会话与消息缓存
  Future<void> clearUserCache(String? userId) async {
    final trimmed = userId?.trim();
    if (trimmed == null || trimmed.isEmpty) return;

    await _sessionsBox?.delete(_sessionsKey(trimmed));

    final msgPrefix = _messagesPrefixForUser(trimmed);
    if (_messagesBox != null) {
      final msgKeys = _messagesBox!.keys
          .where((k) => k is String && k.startsWith(msgPrefix))
          .toList();
      if (msgKeys.isNotEmpty) {
        await _messagesBox!.deleteAll(msgKeys);
      }
    }

    final offlinePrefix = _offlinePrefixForUser(trimmed);
    if (_offlineQueueBox != null) {
      final offlineKeys = _offlineQueueBox!.keys
          .where((k) => k is String && k.startsWith(offlinePrefix))
          .toList();
      if (offlineKeys.isNotEmpty) {
        await _offlineQueueBox!.deleteAll(offlineKeys);
      }
    }
  }

  /// 清空全部本地对话离线缓存（用于全局重置）
  Future<void> clearAllCaches() async {
    await _sessionsBox?.clear();
    await _messagesBox?.clear();
    await _offlineQueueBox?.clear();
  }
}

final hiveStorageServiceProvider = Provider<HiveStorageService>((ref) {
  return HiveStorageService();
});
