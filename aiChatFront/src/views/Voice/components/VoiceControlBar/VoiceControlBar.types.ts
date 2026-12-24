import type { CreateTtsParams, VoiceInfo } from '@/interface/voice'

/** 语音控制栏模式：语音合成或语音识别 */
export type VoiceControlMode = 'tts' | 'stt'

/** 语音识别输入方式：麦克风录音或本地上传 */
export type SttInputMethod = 'record' | 'upload'

/** TTS 模型下拉选项 */
export interface VoiceModelOption {
  label: string
  value: string
  isDefault?: boolean
}

/** STT 模型下拉选项 */
export interface SttModelOption {
  label: string
  value: string
  creditCost?: number
}

/** VoiceControlBar 组件入参 */
export interface VoiceControlBarProps {
  loading?: boolean
  unitCost?: number
  voices: VoiceInfo[]
  initialVoiceId?: string
}

/** 控制栏对外事件回调 */
export interface VoiceControlBarCallbacks {
  onSubmitTts: (params: CreateTtsParams) => void
  onSubmitStt: (payload: { file: File | Blob; language: string; model: string }) => void
  onModelChange: (model: string) => void
  onStop: () => void
}

/** Edge-TTS 默认内置音色兜底字典 */
export const DEFAULT_FALLBACK_VOICES: VoiceInfo[] = [
  // 中文普通话 (精品)
  { voice_id: 'zh-CN-XiaoxiaoNeural', name: '晓晓 (女声·温柔亲切)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-YunxiNeural', name: '云希 (男声·阳光沉稳)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-YunjianNeural', name: '云健 (男声·深沉浑厚)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-XiaoyiNeural', name: '晓伊 (女声·活泼生活)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-YunyangNeural', name: '云扬 (男声·专业严肃)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-YunxiaNeural', name: '云夏 (男声·清澈少年)', language: 'zh-CN', category: '中文普通话 (精品)' },

  // 中文方言 / 地方语言
  { voice_id: 'zh-CN-liaoning-XiaobeiNeural', name: '晓北 (辽宁女声·幽默风趣)', language: 'zh-CN-liaoning', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-CN-shaanxi-XiaoniNeural', name: '晓妮 (陕西女声·质朴地道)', language: 'zh-CN-shaanxi', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-HK-HiuMaanNeural', name: '晓曼 (粤语女声·纯正自然)', language: 'zh-HK', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-HK-HiuGaaiNeural', name: '晓佳 (粤语女声·亲和日常)', language: 'zh-HK', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-HK-WanLungNeural', name: '云龙 (粤语男声·沉稳儒雅)', language: 'zh-HK', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-TW-HsiaoChenNeural', name: '晓臻 (台湾国语·温柔清新)', language: 'zh-TW', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-TW-HsiaoYuNeural', name: '晓雨 (台湾国语·知性亲切)', language: 'zh-TW', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-TW-YunJheNeural', name: '云哲 (台湾男声·知性自然)', language: 'zh-TW', category: '中文方言 / 地方语言' },

  // 国际多语种 (支持中英文跨语言)
  { voice_id: 'en-US-AvaMultilingualNeural', name: 'Ava (美式女声·多语种支持)', language: 'en-US', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'en-US-AndrewMultilingualNeural', name: 'Andrew (美式男声·多语种支持)', language: 'en-US', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'en-US-EmmaMultilingualNeural', name: 'Emma (美式女声·自然亲和)', language: 'en-US', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'en-US-BrianMultilingualNeural', name: 'Brian (美式男声·随和自然)', language: 'en-US', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'de-DE-SeraphinaMultilingualNeural', name: 'Seraphina (德文女声·多语种支持)', language: 'de-DE', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'de-DE-FlorianMultilingualNeural', name: 'Florian (德文男声·多语种支持)', language: 'de-DE', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'fr-FR-VivienneMultilingualNeural', name: 'Vivienne (法文女声·多语种支持)', language: 'fr-FR', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'fr-FR-RemyMultilingualNeural', name: 'Remy (法文男声·多语种支持)', language: 'fr-FR', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'ko-KR-HyunsuMultilingualNeural', name: 'Hyunsu (韩文男声·多语种支持)', language: 'ko-KR', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'it-IT-GiuseppeMultilingualNeural', name: 'Giuseppe (意文男声·多语种支持)', language: 'it-IT', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'ja-JP-NanamiNeural', name: '七海 (日文女声·Nanami)', language: 'ja-JP', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'ja-JP-KeitaNeural', name: '圭太 (日文男声·Keita)', language: 'ja-JP', category: '国际多语种 (支持中英文跨语言)' },

  // 纯正外语 (建议输入对应语种)
  { voice_id: 'en-US-JennyNeural', name: 'Jenny (美式女声·纯正英文)', language: 'en-US', category: '纯正外语 (建议输入对应语种)' },
  { voice_id: 'en-US-GuyNeural', name: 'Guy (美式男声·纯正英文)', language: 'en-US', category: '纯正外语 (建议输入对应语种)' },
  { voice_id: 'en-GB-SoniaNeural', name: 'Sonia (英式女声·纯正英伦)', language: 'en-GB', category: '纯正外语 (建议输入对应语种)' },
  { voice_id: 'ko-KR-SunHiNeural', name: '善姬 (韩文女声·标准韩语)', language: 'ko-KR', category: '纯正外语 (建议输入对应语种)' },
  { voice_id: 'ru-RU-SvetlanaNeural', name: 'Svetlana (俄文女声·流畅纯正)', language: 'ru-RU', category: '纯正外语 (建议输入对应语种)' },
]

/** 科大讯飞默认高保真音色字典 */
export const DEFAULT_XFYUN_VOICES: VoiceInfo[] = [
  { voice_id: 'x4_xiaoyan', name: '小燕 (女声·标准普通话·亲切甜美)', language: 'zh-CN', gender: 'Female', category: '科大讯飞高保真' },
  { voice_id: 'x4_yezi', name: '小露 (女声·知性主播·温和自然)', language: 'zh-CN', gender: 'Female', category: '科大讯飞高保真' },
  { voice_id: 'aisjiuxu', name: '许久 (男声·磁性低沉·沉稳儒雅)', language: 'zh-CN', gender: 'Male', category: '科大讯飞高保真' },
  { voice_id: 'aisjinger', name: '小婧 (女声·亲和助理·灵动清脆)', language: 'zh-CN', gender: 'Female', category: '科大讯飞高保真' },
  { voice_id: 'aisbabyxu', name: '许小宝 (童声·天真活泼·可爱萌系)', language: 'zh-CN', gender: 'Child', category: '科大讯飞高保真' },
]

/** 默认 TTS 模型候选列表 */
export const DEFAULT_VOICE_MODEL_OPTIONS: VoiceModelOption[] = [
  { label: '微软 Edge 神经语音 (Edge-TTS)', value: 'edge-tts', isDefault: true },
  { label: '科大讯飞高保真语音 (xfyun-tts)', value: 'xfyun-tts' },
  { label: 'grok-voice-think-fast-1.0', value: 'grok-voice-think-fast-1.0' },
  { label: 'grok-voice-think-fast-2.0', value: 'grok-voice-think-fast-2.0' },
  { label: 'grok-voice-latest', value: 'grok-voice-latest' },
]

/** 默认 STT 模型候选列表 */
export const DEFAULT_STT_MODEL_OPTIONS: SttModelOption[] = [
  { label: '科大讯飞语音听写 (1 积分)', value: 'xfyun-iat', creditCost: 1 },
  { label: 'Grok 语音识别 (20 积分)', value: 'grok-stt', creditCost: 20 },
]

const RAW_VOICE_ZH_DESCRIPTORS: Record<string, string> = {
  eve: 'Eve · 自然女声',
  ara: 'Ara · 温暖女声',
  rex: 'Rex · 沉稳男声',
  sal: 'Sal · 磁性男声',
  leo: 'Leo · 清晰男声',
  una: 'Una · 温柔女声',
}

/** 格式化音色下拉展示名称 */
export function formatVoiceOptionLabel(voice: VoiceInfo): string {
  if (/[\u4e00-\u9fa5]/.test(voice.name)) {
    return voice.name
  }
  const key = voice.voice_id.toLowerCase()
  return RAW_VOICE_ZH_DESCRIPTORS[key] || voice.name
}

/** 格式化录音时长 MM:SS */
export function formatRecordingTime(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

/** 格式化音频上传文件大小 */
export function formatVoiceFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
