export interface DynamicProviderPreset {
  key: string
  label: string
  name: string
  baseUrl: string
  website: string
  description: string
}

/**
 * 常用 OpenAI 兼容动态供应商快捷模板（仅填充公开端点与说明，不预置任何密钥）
 */
export const DYNAMIC_PROVIDER_PRESETS: DynamicProviderPreset[] = [
  {
    key: 'qiniu',
    label: '七牛云 AI',
    name: 'Qiniu',
    baseUrl: 'https://api.qnaigc.com/v1',
    website: 'https://portal.qiniu.com/ai-inference/model',
    description: '七牛云 AI 大模型推理服务（OpenAI 兼容接口）',
  },
  {
    key: 'modelscope',
    label: '魔搭社区',
    name: 'ModelScope',
    baseUrl: 'https://api-inference.modelscope.cn/v1',
    website: 'https://modelscope.cn',
    description: '魔搭社区 API-Inference 在线推理服务',
  },
  {
    key: 'dashscope',
    label: '阿里云百炼',
    name: 'DashScope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    website: 'https://bailian.console.aliyun.com',
    description: '阿里云百炼模型服务平台（OpenAI 兼容模式）',
  },
  {
    key: 'volcengine',
    label: '火山方舟',
    name: 'VolcengineArk',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    website: 'https://console.volcengine.com/ark',
    description: '字节跳动火山方舟推理服务',
  },
  {
    key: 'custom',
    label: '自定义 OpenAI 兼容',
    name: '',
    baseUrl: '',
    website: '',
    description: '',
  },
]
