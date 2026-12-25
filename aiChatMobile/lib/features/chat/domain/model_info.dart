import 'package:flutter/material.dart';

/// 模型抽屉顶部分组标签
enum ModelTab {
  gemini,
  others,
}

/// 对话模型领域元数据
class ModelInfo {
  final String id;
  final String name;
  final String category;
  final String tag;
  final String description;
  final String latency;
  final String contextWindow;
  final int cost;
  final String billingMode;
  final String? billingBadge;
  final IconData icon;
  final bool isDefault;

  const ModelInfo({
    required this.id,
    required this.name,
    required this.category,
    required this.tag,
    required this.description,
    required this.latency,
    required this.contextWindow,
    required this.cost,
    this.billingMode = 'flat_per_request',
    this.billingBadge,
    required this.icon,
    this.isDefault = false,
  });

  /// 透明费用展示文案（区分免费、固定档与阶梯按量起步价）
  String get costLabel {
    if (cost <= 0) return '0 算力点 · 免费';
    if (billingBadge != null && billingBadge!.trim().isNotEmpty) {
      return billingBadge!.trim();
    }
    if (billingMode == 'token_usage_with_reserve') {
      return '$cost 算力点起';
    }
    return '$cost 算力点/次';
  }
}

/// 移动端预置对话模型目录（与服务端及 PC 端默认模型顺序保持一致）
const List<ModelInfo> kAvailableChatModels = [
  ModelInfo(
    id: 'deepseek/deepseek-v4.1-flash-1214',
    name: 'DeepSeek V4.1 Flash 1214',
    category: '通用全能',
    tag: '默认推荐',
    description: 'DeepSeek V4.1 Flash 1214，支持 1M 上下文、图文理解与并行工具调用',
    latency: '50ms',
    contextWindow: '1M',
    cost: 5,
    icon: Icons.bolt_rounded,
    isDefault: true,
  ),
  ModelInfo(
    id: 'glm-4-flash',
    name: 'GLM-4-Flash',
    category: '通用全能',
    tag: '智谱免费',
    description: '智谱 AI 官方永久免费通用大模型，毫秒级快速响应与日常通用问答',
    latency: '30ms',
    contextWindow: '128k',
    cost: 10,
    icon: Icons.flash_on_rounded,
  ),
  ModelInfo(
    id: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
    name: 'DeepSeek-R1-Distill (7B)',
    category: '深度推理 (Reasoning)',
    tag: '开源推理',
    description: '硅基流动 DeepSeek-R1 蒸馏模型，具备强大深度思考与思维链推导能力',
    latency: '60ms',
    contextWindow: '128k',
    cost: 10,
    icon: Icons.psychology_alt_rounded,
  ),
  ModelInfo(
    id: 'Qwen/Qwen2.5-Coder-7B-Instruct',
    name: 'Qwen2.5-Coder (7B)',
    category: '代码极速',
    tag: '代码专家',
    description: '硅基流动通义千问代码特化模型，专注算法编写、架构设计与工程调试',
    latency: '50ms',
    contextWindow: '128k',
    cost: 10,
    icon: Icons.terminal_rounded,
  ),
];
