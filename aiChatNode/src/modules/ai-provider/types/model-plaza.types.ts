/**
 * 阶梯按量积分计费规则（存放在 ai_models.plazaMeta.pricingRule，零迁移扩展）
 */
export interface AiModelTieredPricingRule {
  /** 常规区最小保底积分（起步价） */
  minCredits: number;
  /** 缓存命中输入折算倍率（如 0.1 表示缓存 Token 按 1/10 计费） */
  cachedInputRatio?: number;
  /** 长上下文跳档阈值（promptTokens 超过该值切换长上下文单价与保底） */
  longContextThreshold?: number;
  /** 长上下文区输入单价（积分 / 1k tokens） */
  longContextInputPrice?: number;
  /** 长上下文区输出单价（积分 / 1k tokens） */
  longContextOutputPrice?: number;
  /** 长上下文区最小保底积分 */
  longContextMinCredits?: number;
  /** 前端展示短标签，如 "10 积分起 · >100K 阶梯" */
  billingBadge?: string;
}

/**
 * 模型广场扩展元数据（存于 ai_models.plazaMeta JSONB）
 */
export interface AiModelPlazaMeta {
  /** 对话模型选择器与广场展示简名，如 Conatus Free / GLM 5.4 */
  shortName?: string;
  /** 模型原厂品牌名，如 zAI / Aliyun / DeepSeek / MiniMax / Moonshot / ByteDance */
  vendor?: string;
  /** 策展徽标，如 限时免费 / 免费 / 上新 / 热门 */
  badges?: string[];
  /** 能力标签，如 深度思考 / 视觉理解 / 工具调用 / 长上下文 / AI 编程 */
  tags?: string[];
  /** 是否支持 Function Calling 工具调用 */
  supportsToolCalling?: boolean;
  /** 输入模态，如 ['text', 'image', 'video'] */
  inputModalities?: string[];
  /** 适用场景一句话建议 */
  recommendedFor?: string;
  /** 阶梯按量计费规则（仅 token_usage_with_reserve 阶梯模型配置） */
  pricingRule?: AiModelTieredPricingRule;
}

/**
 * 新用户 / 未自定义偏好用户的默认对话模型启用清单（严格按从上到下顺序）
 */
export const DEFAULT_USER_ENABLED_CHAT_MODEL_IDS: readonly string[] = [
  'deepseek/deepseek-v4.1-flash-1214',
  'qiniu/conatus-free',
  'nvidia/nemotron-3-ultra-550b-a55b0-free',
  'minimax/minimax-m4',
  'qwen/qwen4-max',
  'z-ai/glm-5.4',
  'bytedance/doubao-seed-2-1-lite',
];

/**
 * 用户个性化模型偏好结构（持久化于 users.preferences.modelPreferences）
 */
export interface UserModelPreferences {
  /** 用户主动启用的对话模型有序列表；未配置时自动回退默认 7 款 */
  enabledChatModelIds?: string[];
  /** 非对话模态（image/video/voice）中用户手动停用的模型 ID */
  disabledOtherModelIds?: string[];
}

/**
 * 推导模型在对话下拉与广场中的简洁展示名
 */
export function resolveModelShortName(params: {
  modelId: string;
  modelName?: string | null;
  plazaMeta?: AiModelPlazaMeta | null;
}): string {
  const customShort = params.plazaMeta?.shortName?.trim();
  if (customShort) {
    return customShort;
  }

  const rawName = (params.modelName || params.modelId || '').trim();
  // 剥离尾部供应商括号后缀，例如 "GLM-5.4 (Qiniu)" -> "GLM-5.4"
  const withoutVendorSuffix = rawName
    .replace(/\s*[（(][^()（）]{1,24}[）)]\s*$/, '')
    .trim();

  if (!withoutVendorSuffix) {
    return params.modelId;
  }

  // 对常见连字符版本号适度空格化，保持简洁易读
  return withoutVendorSuffix.replace(/^Qiniu\s+/i, '').trim();
}

/**
 * 按 modelId 与供应商名兜底推导模型原厂品牌
 */
export function resolveModelVendor(params: {
  modelId: string;
  providerName?: string | null;
  plazaMeta?: AiModelPlazaMeta | null;
}): string {
  if (params.plazaMeta?.vendor?.trim()) {
    return params.plazaMeta.vendor.trim();
  }

  const id = (params.modelId || '').toLowerCase();
  if (id.startsWith('z-ai/') || id.startsWith('glm-') || id.startsWith('cogview-')) {
    return 'zAI';
  }
  if (id.startsWith('deepseek/') || id.includes('deepseek')) {
    return 'DeepSeek';
  }
  if (id.startsWith('qwen/') || id.startsWith('qwen') || id.startsWith('wan-ai/')) {
    return 'Aliyun';
  }
  if (id.startsWith('minimax/')) {
    return 'MiniMax';
  }
  if (id.startsWith('moonshotai/') || id.includes('kimi')) {
    return 'Moonshot';
  }
  if (id.startsWith('bytedance/') || id.startsWith('doubao-')) {
    return 'ByteDance';
  }
  if (id.startsWith('stepfun/')) {
    return 'Stepfun';
  }
  if (id.startsWith('tencent/')) {
    return 'Tencent';
  }
  if (id.startsWith('sensenova/')) {
    return 'SenseTime';
  }
  if (id.startsWith('xiaomi/')) {
    return 'Xiaomi';
  }
  if (id.startsWith('nvidia/')) {
    return 'Nvidia';
  }
  if (id.startsWith('qiniu/')) {
    return '七牛云';
  }
  if (id.includes('grok')) {
    return 'xAI';
  }
  if (id.startsWith('kwai-kolors/')) {
    return 'Kwai';
  }
  if (id.startsWith('spark-') || id.startsWith('xfyun-')) {
    return 'iFLYTEK';
  }
  if (id.startsWith('edge-')) {
    return 'Microsoft';
  }
  if (id.startsWith('anthropic/') || id.includes('claude')) {
    return 'Anthropic';
  }
  if (id.startsWith('openai/') || id.startsWith('gpt-')) {
    return 'OpenAI';
  }
  if (id.startsWith('meta/') || id.includes('muse-')) {
    return 'Meta';
  }
  if (id.startsWith('google/') || id.includes('gemini')) {
    return 'Google';
  }

  return params.providerName?.trim() || 'Other';
}

/**
 * 合并模型持久化 plazaMeta 与运行时兜底能力标签
 */
export function resolveEffectivePlazaMeta(params: {
  modelId: string;
  modelName?: string | null;
  category?: 'chat' | 'image' | 'video' | 'voice' | string;
  contextLength?: number;
  creditCost?: number;
  supportsVision?: boolean;
  supportsReasoning?: boolean;
  providerName?: string | null;
  plazaMeta?: AiModelPlazaMeta | null;
}): Required<
  Pick<
    AiModelPlazaMeta,
    'shortName' | 'vendor' | 'badges' | 'tags' | 'supportsToolCalling' | 'inputModalities'
  >
> & { recommendedFor?: string; pricingRule?: AiModelTieredPricingRule } {
  const existing = params.plazaMeta || {};
  const shortName = resolveModelShortName(params);
  const vendor = resolveModelVendor(params);
  const badges = Array.isArray(existing.badges) ? [...existing.badges] : [];
  if (Number(params.creditCost ?? 0) === 0 && !badges.some((b) => b.includes('免费'))) {
    badges.unshift('免费');
  }

  const inputModalities =
    Array.isArray(existing.inputModalities) && existing.inputModalities.length > 0
      ? [...existing.inputModalities]
      : params.supportsVision
        ? ['text', 'image']
        : ['text'];

  const tagSet = new Set<string>(Array.isArray(existing.tags) ? existing.tags : []);
  if (params.supportsReasoning) {
    tagSet.add('深度思考');
  }
  if (params.supportsVision) {
    tagSet.add('视觉理解');
  } else if (params.supportsVision === false) {
    tagSet.delete('视觉理解');
  }
  if (inputModalities.includes('video')) {
    tagSet.add('视频理解');
  }
  if (inputModalities.includes('audio')) {
    tagSet.add('音频理解');
  }
  if (existing.supportsToolCalling) {
    tagSet.add('工具调用');
  }
  if (Number(params.contextLength ?? 0) >= 1000000) {
    tagSet.add('1M 上下文');
  }
  if (params.category === 'image') {
    tagSet.add('图像生成');
  } else if (params.category === 'video') {
    tagSet.add('视频生成');
  } else if (params.category === 'voice') {
    tagSet.add('语音交互');
  }

  return {
    shortName,
    vendor,
    badges,
    tags: Array.from(tagSet),
    supportsToolCalling: Boolean(existing.supportsToolCalling),
    inputModalities,
    ...(existing.recommendedFor ? { recommendedFor: existing.recommendedFor } : {}),
    ...(existing.pricingRule ? { pricingRule: existing.pricingRule } : {}),
  };
}
