/// ERJ Code 远程控制面领域模型（1:1 对齐后端 code-control 契约）
class RemoteDeviceModel {
  final String id;
  final String deviceKey;
  final String deviceName;
  final String platform;
  final String appVersion;
  final String? activeWorkspace;
  final bool isOnline;
  final bool imNotifyEnabled;
  final DateTime? lastHeartbeatAt;

  const RemoteDeviceModel({
    required this.id,
    required this.deviceKey,
    required this.deviceName,
    required this.platform,
    required this.appVersion,
    this.activeWorkspace,
    required this.isOnline,
    required this.imNotifyEnabled,
    this.lastHeartbeatAt,
  });

  factory RemoteDeviceModel.fromJson(Map<String, dynamic> json) {
    return RemoteDeviceModel(
      id: (json['id'] ?? '').toString(),
      deviceKey: (json['deviceKey'] ?? '').toString(),
      deviceName: (json['deviceName'] ?? '').toString(),
      platform: (json['platform'] ?? 'win32').toString(),
      appVersion: (json['appVersion'] ?? '').toString(),
      activeWorkspace: json['activeWorkspace']?.toString(),
      isOnline: json['isOnline'] == true,
      imNotifyEnabled: json['imNotifyEnabled'] != false,
      lastHeartbeatAt: DateTime.tryParse(
        (json['lastHeartbeatAt'] ?? '').toString(),
      ),
    );
  }
}

class RemoteFileDiffStat {
  final String path;
  final int additions;
  final int deletions;

  const RemoteFileDiffStat({
    required this.path,
    required this.additions,
    required this.deletions,
  });

  factory RemoteFileDiffStat.fromJson(Map<String, dynamic> json) {
    return RemoteFileDiffStat(
      path: (json['path'] ?? '').toString(),
      additions: (json['additions'] as num?)?.toInt() ?? 0,
      deletions: (json['deletions'] as num?)?.toInt() ?? 0,
    );
  }
}

class RemoteBackgroundTaskModel {
  final String taskId;
  final String command;
  final String status;
  final bool isDaemon;
  final int durationMs;

  const RemoteBackgroundTaskModel({
    required this.taskId,
    required this.command,
    required this.status,
    required this.isDaemon,
    required this.durationMs,
  });

  factory RemoteBackgroundTaskModel.fromJson(Map<String, dynamic> json) {
    return RemoteBackgroundTaskModel(
      taskId: (json['taskId'] ?? '').toString(),
      command: (json['command'] ?? '').toString(),
      status: (json['status'] ?? '').toString(),
      isDaemon: json['isDaemon'] == true,
      durationMs: (json['durationMs'] as num?)?.toInt() ?? 0,
    );
  }
}

class RemoteCodingSessionModel {
  final String id;
  final String deviceId;
  final String deviceName;
  final bool isDeviceOnline;
  final String remoteSessionId;
  final String shortCode;
  final String title;
  final String workspaceRoot;
  final String projectName;
  final bool isSshRemote;
  final String mode;
  final String modelId;
  final String status;
  final int currentStep;
  final String latestSummary;
  final List<RemoteFileDiffStat> changedFiles;
  final List<RemoteBackgroundTaskModel> backgroundTasks;
  final String terminalTail;
  final int totalTokens;
  final double chargedCredits;
  final String? lastError;
  final DateTime? updatedAt;

  const RemoteCodingSessionModel({
    required this.id,
    required this.deviceId,
    required this.deviceName,
    required this.isDeviceOnline,
    required this.remoteSessionId,
    required this.shortCode,
    required this.title,
    required this.workspaceRoot,
    required this.projectName,
    required this.isSshRemote,
    required this.mode,
    required this.modelId,
    required this.status,
    required this.currentStep,
    this.latestSummary = '',
    this.changedFiles = const [],
    this.backgroundTasks = const [],
    this.terminalTail = '',
    this.totalTokens = 0,
    this.chargedCredits = 0,
    this.lastError,
    this.updatedAt,
  });

  bool get isActive =>
      status == 'running' ||
      status == 'awaiting_tool_approval' ||
      status == 'awaiting_plan_approval';

  bool get isAwaitingApproval =>
      status == 'awaiting_tool_approval' || status == 'awaiting_plan_approval';

  int get totalAdditions =>
      changedFiles.fold(0, (sum, item) => sum + item.additions);

  int get totalDeletions =>
      changedFiles.fold(0, (sum, item) => sum + item.deletions);

  factory RemoteCodingSessionModel.fromJson(Map<String, dynamic> json) {
    final summary = json['summaryPayload'] is Map<String, dynamic>
        ? json['summaryPayload'] as Map<String, dynamic>
        : const <String, dynamic>{};

    return RemoteCodingSessionModel(
      id: (json['id'] ?? '').toString(),
      deviceId: (json['deviceId'] ?? '').toString(),
      deviceName: (json['deviceName'] ?? '').toString(),
      isDeviceOnline: json['isDeviceOnline'] == true,
      remoteSessionId: (json['remoteSessionId'] ?? '').toString(),
      shortCode: (json['shortCode'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      workspaceRoot: (json['workspaceRoot'] ?? '').toString(),
      projectName: (json['projectName'] ?? '').toString(),
      isSshRemote: json['isSshRemote'] == true,
      mode: (json['mode'] ?? 'agent').toString(),
      modelId: (json['modelId'] ?? '').toString(),
      status: (json['status'] ?? 'idle').toString(),
      currentStep: (json['currentStep'] as num?)?.toInt() ?? 0,
      latestSummary: (summary['latestSummary'] ?? '').toString(),
      changedFiles: (summary['changedFiles'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(RemoteFileDiffStat.fromJson)
              .toList() ??
          const [],
      backgroundTasks: (summary['backgroundTasks'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(RemoteBackgroundTaskModel.fromJson)
              .toList() ??
          const [],
      terminalTail: (summary['terminalTail'] ?? '').toString(),
      totalTokens: (summary['totalTokens'] as num?)?.toInt() ?? 0,
      chargedCredits: (summary['chargedCredits'] as num?)?.toDouble() ?? 0,
      lastError: json['lastError']?.toString(),
      updatedAt: DateTime.tryParse((json['updatedAt'] ?? '').toString()),
    );
  }
}

class RemoteApprovalModel {
  final String id;
  final String deviceId;
  final String sessionRecordId;
  final String remoteSessionId;
  final String shortCode;
  final String approvalType;
  final String? toolName;
  final String title;
  final String projectName;
  final String deviceName;
  final String riskLevel;
  final String? riskReason;
  final Map<String, dynamic> payload;
  final String status;
  final String? decidedBySource;
  final String? decisionNote;
  final DateTime? expiresAt;
  final DateTime? createdAt;

  const RemoteApprovalModel({
    required this.id,
    required this.deviceId,
    required this.sessionRecordId,
    required this.remoteSessionId,
    required this.shortCode,
    required this.approvalType,
    this.toolName,
    required this.title,
    required this.projectName,
    required this.deviceName,
    required this.riskLevel,
    this.riskReason,
    this.payload = const {},
    required this.status,
    this.decidedBySource,
    this.decisionNote,
    this.expiresAt,
    this.createdAt,
  });

  bool get isPlan => approvalType == 'plan';
  bool get isPending => status == 'pending';

  List<String> get planSteps => (payload['steps'] as List?)
          ?.map((e) => e.toString())
          .where((s) => s.isNotEmpty)
          .toList() ??
      const [];

  List<String> get planTargetFiles => (payload['targetFiles'] as List?)
          ?.map((e) => e.toString())
          .where((s) => s.isNotEmpty)
          .toList() ??
      const [];

  String? get planVerificationCommand {
    final cmd = payload['verificationCommand']?.toString().trim();
    return (cmd == null || cmd.isEmpty) ? null : cmd;
  }

  factory RemoteApprovalModel.fromJson(Map<String, dynamic> json) {
    return RemoteApprovalModel(
      id: (json['id'] ?? '').toString(),
      deviceId: (json['deviceId'] ?? '').toString(),
      sessionRecordId: (json['sessionRecordId'] ?? '').toString(),
      remoteSessionId: (json['remoteSessionId'] ?? '').toString(),
      shortCode: (json['shortCode'] ?? '').toString(),
      approvalType: (json['approvalType'] ?? 'tool').toString(),
      toolName: json['toolName']?.toString(),
      title: (json['title'] ?? '').toString(),
      projectName: (json['projectName'] ?? '').toString(),
      deviceName: (json['deviceName'] ?? '').toString(),
      riskLevel: (json['riskLevel'] ?? 'high').toString(),
      riskReason: json['riskReason']?.toString(),
      payload: json['payload'] is Map<String, dynamic>
          ? json['payload'] as Map<String, dynamic>
          : const {},
      status: (json['status'] ?? 'pending').toString(),
      decidedBySource: json['decidedBySource']?.toString(),
      decisionNote: json['decisionNote']?.toString(),
      expiresAt: DateTime.tryParse((json['expiresAt'] ?? '').toString()),
      createdAt: DateTime.tryParse((json['createdAt'] ?? '').toString()),
    );
  }
}

class RemoteImTargetModel {
  final String id;
  final String instanceId;
  final String channelType;
  final String targetFromId;
  final String? label;
  final bool isEnabled;
  final bool notifyOnComplete;
  final DateTime? lastNotifiedAt;

  const RemoteImTargetModel({
    required this.id,
    required this.instanceId,
    required this.channelType,
    required this.targetFromId,
    this.label,
    required this.isEnabled,
    required this.notifyOnComplete,
    this.lastNotifiedAt,
  });

  factory RemoteImTargetModel.fromJson(Map<String, dynamic> json) {
    return RemoteImTargetModel(
      id: (json['id'] ?? '').toString(),
      instanceId: (json['instanceId'] ?? '').toString(),
      channelType: (json['channelType'] ?? '').toString(),
      targetFromId: (json['targetFromId'] ?? '').toString(),
      label: json['label']?.toString(),
      isEnabled: json['isEnabled'] != false,
      notifyOnComplete: json['notifyOnComplete'] != false,
      lastNotifiedAt: DateTime.tryParse(
        (json['lastNotifiedAt'] ?? '').toString(),
      ),
    );
  }
}

class ImPairCodeResult {
  final String pairCode;
  final int expiresInSeconds;
  final String bindCommand;

  const ImPairCodeResult({
    required this.pairCode,
    required this.expiresInSeconds,
    required this.bindCommand,
  });

  factory ImPairCodeResult.fromJson(Map<String, dynamic> json) {
    return ImPairCodeResult(
      pairCode: (json['pairCode'] ?? '').toString(),
      expiresInSeconds: (json['expiresInSeconds'] as num?)?.toInt() ?? 300,
      bindCommand: (json['bindCommand'] ?? '').toString(),
    );
  }
}

class CodeControlOverviewModel {
  final List<RemoteDeviceModel> devices;
  final List<RemoteCodingSessionModel> sessions;
  final List<RemoteApprovalModel> pendingApprovals;
  final List<RemoteImTargetModel> imTargets;

  const CodeControlOverviewModel({
    this.devices = const [],
    this.sessions = const [],
    this.pendingApprovals = const [],
    this.imTargets = const [],
  });

  factory CodeControlOverviewModel.fromJson(Map<String, dynamic> json) {
    return CodeControlOverviewModel(
      devices: (json['devices'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(RemoteDeviceModel.fromJson)
              .toList() ??
          const [],
      sessions: (json['sessions'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(RemoteCodingSessionModel.fromJson)
              .toList() ??
          const [],
      pendingApprovals: (json['pendingApprovals'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(RemoteApprovalModel.fromJson)
              .toList() ??
          const [],
      imTargets: (json['imTargets'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(RemoteImTargetModel.fromJson)
              .toList() ??
          const [],
    );
  }
}

class CodeSessionDetailModel {
  final RemoteCodingSessionModel session;
  final List<RemoteApprovalModel> approvals;

  const CodeSessionDetailModel({
    required this.session,
    this.approvals = const [],
  });

  factory CodeSessionDetailModel.fromJson(Map<String, dynamic> json) {
    return CodeSessionDetailModel(
      session: RemoteCodingSessionModel.fromJson(
        json['session'] as Map<String, dynamic>? ?? const {},
      ),
      approvals: (json['approvals'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(RemoteApprovalModel.fromJson)
              .toList() ??
          const [],
    );
  }
}
