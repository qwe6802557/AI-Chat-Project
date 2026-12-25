import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/theme/stitch_tokens.dart';
import '../../domain/channel_model.dart';
import '../../domain/workflow_model.dart';
import '../../providers/orchestration_provider.dart';

/// IM 通道实例凭据与角色/工作流绑定配置抽屉
class ChannelConfigSheet extends ConsumerStatefulWidget {
  final ChannelInstanceModel instance;

  const ChannelConfigSheet({
    super.key,
    required this.instance,
  });

  @override
  ConsumerState<ChannelConfigSheet> createState() => _ChannelConfigSheetState();
}

class _ChannelConfigSheetState extends ConsumerState<ChannelConfigSheet> {
  late final TextEditingController _nameCtrl;
  final _key1Ctrl = TextEditingController();
  final _key2Ctrl = TextEditingController();
  String? _roleId;
  String? _workflowId;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _nameCtrl = TextEditingController(text: widget.instance.displayName);
    _roleId = widget.instance.roleId;
    _workflowId = widget.instance.workflowId;
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _key1Ctrl.dispose();
    _key2Ctrl.dispose();
    super.dispose();
  }

  ({String label1, String hint1, String label2, String hint2})?
      _credentialMeta(String type) {
    switch (type) {
      case 'wecom_bot':
        return (
          label1: '企微 Bot ID',
          hint1:
              widget.instance.credentialsMasked['botId'] ?? '输入企微智能机器人 Bot ID',
          label2: '企微 Bot Secret',
          hint2: widget.instance.credentialsMasked['secret'] != null
              ? '已配置（留空保留原值）'
              : '输入 WebSocket 长连接 Secret',
        );
      case 'feishu':
        return (
          label1: '飞书 App ID',
          hint1: widget.instance.credentialsMasked['appId'] ?? 'cli_xxx',
          label2: '飞书 App Secret',
          hint2: '输入飞书开放平台 App Secret',
        );
      case 'dingtalk':
        return (
          label1: '钉钉 Client ID (AppKey)',
          hint1: widget.instance.credentialsMasked['appId'] ?? '开放平台 AppKey',
          label2: '钉钉 Client Secret',
          hint2: '输入开放平台 AppSecret',
        );
      case 'qq':
        return (
          label1: 'QQ AppID',
          hint1: widget.instance.credentialsMasked['appId'] ?? '开放平台 AppID',
          label2: 'QQ AppSecret',
          hint2: '输入开放平台 AppSecret',
        );
      default:
        return null;
    }
  }

  Future<void> _save() async {
    final id = widget.instance.id;
    if (id == null) return;
    setState(() => _saving = true);

    Map<String, dynamic>? creds;
    final v1 = _key1Ctrl.text.trim();
    final v2 = _key2Ctrl.text.trim();
    if (widget.instance.channelType == 'wecom_bot' &&
        (v1.isNotEmpty || v2.isNotEmpty)) {
      creds = {
        if (v1.isNotEmpty) 'botId': v1,
        if (v2.isNotEmpty) 'secret': v2,
      };
    } else if (widget.instance.channelType != 'weixin' &&
        (v1.isNotEmpty || v2.isNotEmpty)) {
      creds = {
        if (v1.isNotEmpty) 'appId': v1,
        if (v2.isNotEmpty) 'appSecret': v2,
      };
    }

    try {
      await ref.read(orchestrationRepositoryProvider).updateInstanceSettings(
            id,
            instanceName: _nameCtrl.text.trim(),
            roleId: _roleId,
            clearRoleId: _roleId == null,
            workflowId: _workflowId,
            clearWorkflowId: _workflowId == null,
            credentials: creds,
          );
      ref.invalidate(channelInstancesProvider);
      if (mounted) {
        Navigator.of(context).pop();
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('通道配置保存成功')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('保存失败: $e'),
            backgroundColor: StitchTokens.crimsonStop,
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final roles = ref.watch(agentRolesProvider).valueOrNull ?? const [];
    final workflows =
        ref.watch(publishedWorkflowsProvider).valueOrNull ?? const [];
    final credMeta = _credentialMeta(widget.instance.channelType);

    return Container(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.of(context).size.height * 0.85,
      ),
      padding: EdgeInsets.fromLTRB(
        16.0,
        14.0,
        16.0,
        16.0 + MediaQuery.of(context).viewInsets.bottom,
      ),
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(StitchTokens.radius2Xl),
        ),
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              '配置 · ${widget.instance.channelLabel}',
              style: const TextStyle(
                fontSize: 16.0,
                fontWeight: FontWeight.w700,
                color: StitchTokens.onSurface,
              ),
            ),
            const SizedBox(height: 12.0),
            const Text(
              '实例备注名称',
              style: TextStyle(fontSize: 12.0, color: Color(0xFF475569)),
            ),
            const SizedBox(height: 4.0),
            TextField(
              controller: _nameCtrl,
              decoration: InputDecoration(
                isDense: true,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10.0),
                ),
              ),
            ),
            const SizedBox(height: 12.0),
            const Text(
              '绑定智能体角色',
              style: TextStyle(fontSize: 12.0, color: Color(0xFF475569)),
            ),
            const SizedBox(height: 4.0),
            DropdownButtonFormField<String?>(
              initialValue: roles.any((r) => r.id == _roleId) ? _roleId : null,
              isExpanded: true,
              decoration: InputDecoration(
                isDense: true,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10.0),
                ),
              ),
              items: [
                const DropdownMenuItem<String?>(
                  value: null,
                  child: Text('不指定（使用默认配置）'),
                ),
                ...roles.map(
                  (r) => DropdownMenuItem<String?>(
                    value: r.id,
                    child: Text(r.isTeam ? '${r.name} (Swarm)' : r.name),
                  ),
                ),
              ],
              onChanged: (val) => setState(() => _roleId = val),
            ),
            const SizedBox(height: 12.0),
            const Text(
              '绑定已发布工作流（优先执行）',
              style: TextStyle(fontSize: 12.0, color: Color(0xFF475569)),
            ),
            const SizedBox(height: 4.0),
            DropdownButtonFormField<String?>(
              initialValue: workflows.any((w) => w.id == _workflowId)
                  ? _workflowId
                  : null,
              isExpanded: true,
              decoration: InputDecoration(
                isDense: true,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10.0),
                ),
              ),
              items: [
                const DropdownMenuItem<String?>(
                  value: null,
                  child: Text('不绑定（走绑定角色）'),
                ),
                ...workflows.map(
                  (WorkflowItemModel w) => DropdownMenuItem<String?>(
                    value: w.id,
                    child: Text('${w.name} (v${w.version})'),
                  ),
                ),
              ],
              onChanged: (val) => setState(() => _workflowId = val),
            ),
            if (credMeta != null) ...[
              const SizedBox(height: 12.0),
              Text(
                credMeta.label1,
                style:
                    const TextStyle(fontSize: 12.0, color: Color(0xFF475569)),
              ),
              const SizedBox(height: 4.0),
              TextField(
                controller: _key1Ctrl,
                decoration: InputDecoration(
                  isDense: true,
                  hintText: credMeta.hint1,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(10.0),
                  ),
                ),
              ),
              const SizedBox(height: 10.0),
              Text(
                credMeta.label2,
                style:
                    const TextStyle(fontSize: 12.0, color: Color(0xFF475569)),
              ),
              const SizedBox(height: 4.0),
              TextField(
                controller: _key2Ctrl,
                obscureText: true,
                decoration: InputDecoration(
                  isDense: true,
                  hintText: credMeta.hint2,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(10.0),
                  ),
                ),
              ),
            ],
            const SizedBox(height: 16.0),
            FilledButton(
              onPressed: _saving ? null : _save,
              style: FilledButton.styleFrom(
                backgroundColor: StitchTokens.primary,
              ),
              child: Text(_saving ? '保存中...' : '保存通道配置'),
            ),
          ],
        ),
      ),
    );
  }
}
