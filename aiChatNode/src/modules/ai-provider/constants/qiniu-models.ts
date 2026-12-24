import { QINIU_ECOSYSTEM_OVERSEAS_MODELS } from './qiniu/qiniu-ecosystem-overseas.models';
import { QINIU_FEATURED_MODELS } from './qiniu/qiniu-featured.models';
import { QINIU_GLM_KIMI_MODELS } from './qiniu/qiniu-glm-kimi.models';
import {
  QINIU_RETIRED_MODEL_IDS,
  type QiniuChatModelSeed,
} from './qiniu/qiniu-model.types';
import { QINIU_QWEN_MINIMAX_MODELS } from './qiniu/qiniu-qwen-minimax.models';

export { QINIU_RETIRED_MODEL_IDS, type QiniuChatModelSeed };

/**
 * 七牛云 52 款 OpenAI 兼容在役对话/多模态模型清单（含 48 款国产及开源主力 + 4 款海外进阶模型，全额走 Token 融合包或免费额度）
 * 排序 1~7 对应用户默认开启的 7 款推荐对话模型（首位为全局默认对话模型）
 */
export const QINIU_ACTIVE_CHAT_MODELS: readonly QiniuChatModelSeed[] = [
  ...QINIU_FEATURED_MODELS,
  ...QINIU_GLM_KIMI_MODELS,
  ...QINIU_QWEN_MINIMAX_MODELS,
  ...QINIU_ECOSYSTEM_OVERSEAS_MODELS,
];
