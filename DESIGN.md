# Design System: ERJ Chat Commercial Edition v2.5 (Swiss Optical Ceramic)

> **视觉母版与云端归档**:
> - **2K 视觉源母版（Google Flow · Nano Banana 3）**: [ERJ Chat Web v2 — 4 Commercial Aesthetics](https://flow.google.com/u/2/project/dbc3e29e-80b3-40fc-a14d-f1ea223afe56) — 选定「方向 A · 瑞士光学微立体陶瓷风（Swiss Optical Ceramic v2.5）」，覆盖全站 15 屏 2K 商业旗舰母版（含新增超管模型运行控制台、智能助理接入平台与更新弹窗）及无底座悬空透明 3D 光学雕塑资产。
> - **云端原型 v2（Google Stitch）**: [ERJ Chat Commercial Redesign v2](https://stitch.google.com/projects/17941951049852133359)
> - **云端原型 v1 历史归档（完整保留）**: [ERJ Chat Commercial Redesign (Google Stitch)](https://stitch.google.com/projects/2716864981679666495) — 共 22 项画布资产。

## 1. 产品定位与商业规范（硬约束）
- **统一品牌名**：全端统一使用 **`ERJ Chat`**（严禁出现 `AICHAT`、`ERJ CHAT`、`创作控制台` 等旧名称）。
- **商业模式**：**100% 免费开放使用** — 严禁任何定价表、订阅套餐层级（Pro / Enterprise）或“升级 / 充值”诱导按钮；保留透明的**积分账本（Credits）**配额体系与失败全额退还提示。
- **合规备案**：页脚与“关于弹窗”统一使用真实备案号 **`蜀ICP备2026054363号-1`**。
- **核心气质**：**Swiss Optical Ceramic（瑞士光学微立体陶瓷风）** — 对标 Apple / Stripe 精密工业美学：冷白陶瓷画布 `#F5F7FA`、纯白微浮雕悬浮面板 `#FFFFFF`、多层光学漫反射阴影与顶部内高光、1px 金属发丝边框 `#DCE3EC`、深墨排版 `#0B1220` 与单一皇家钴蓝主强调色。

## 2. Color Palette & Optical Elevation Tokens
| Token 角色 | 色值 / 参数 | 用途 |
| :--- | :--- | :--- |
| Primary Canvas (`--erj-canvas`) | `#F5F7FA` | 冷白陶瓷主画布、认证画廊与落地页点阵底面 |
| Pure Surface (`--erj-surface`) | `#FFFFFF` | 微浮雕卡片、侧边栏、弹框、悬浮命令岛、表格容器 |
| Surface Subtle (`--erj-surface-subtle`) | `#F1F5F9` | 分段 Tab 轨道（Segmented Track）、次级分隔底 |
| Surface Code (`--erj-surface-code`) | `#F8FAFC` | 推理折叠面板、代码/引用内凹井、表头底色 |
| Hairline Border (`--erj-border`) | `#DCE3EC` | 全局 1px 金属发丝边框（强边界 `#CBD5E1`） |
| Ink Primary (`--erj-ink-primary`) | `#0B1220` | 主标题、核心指标数字、激活文字（**禁用 `#000000`**） |
| Ink Secondary (`--erj-ink-secondary`) | `#1E293B` | 正文段落、表格单元格内容 |
| Ink Muted (`--erj-ink-muted`) | `#64748B` | 辅助说明、占位提示、时间戳与次级标签 |
| Ink Subtle (`--erj-ink-subtle`) | `#94A3B8` | 弱化图标、输入 placeholder |
| Accent Cobalt (`--erj-accent`) | `#2563EB` | 全站唯一主强调色（Hover `#1D4ED8`）：主 CTA、激活态、焦点环 |
| Accent Soft (`--erj-accent-soft`) | `#EFF6FF` | 选中态卡片/会话背景、引用高亮背景（配合 `#BFDBFE` 边框） |
| Status Mint (`--erj-mint`) | `#059669` | 完成态、免费引擎、高置信度标签（柔底 `#ECFDF5`，字色 `#065F46`） |
| Status Amber (`--erj-amber`) | `#D97706` | 中止态、故障转移提示、警告日志（柔底 `#FFFBEB`） |
| Status Coral (`--erj-coral`) | `#DC2626` | 危险删除、高危工具审批、解析/执行失败（柔底 `#FEF2F2`） |
| Card Optical Elevation (`--erj-shadow-card`) | `0 1px 2px rgba(11,18,32,.04), 0 8px 24px -6px rgba(11,18,32,.06)` | 常规微立体纯白面板、消息卡片、Bento 卡片 |
| Floating Elevation (`--erj-shadow-floating`) | `0 2px 6px rgba(11,18,32,.04), 0 16px 38px -10px rgba(11,18,32,.11)` | 登录卡片、底部命令输入岛、模型横评悬浮舱 |
| Cobalt CTA Glow (`--erj-shadow-cta`) | `0 1px 2px rgba(29,78,216,.2), 0 6px 16px -4px rgba(37,99,235,.3)` | 皇家钴蓝主行动按钮光学微投影 |
| Top Optical Specular (`--erj-highlight-inset`) | `inset 0 1px 0 rgba(255,255,255,.92)` | 纯白悬浮面板顶部 1px 精密内高光 |

### 原生透明 3D 光学主视觉资产 (`aiChatFront/src/assets/visuals/`)
- `auth-crystal-icosahedron.webp`：登录/注册认证页左侧冷白陶瓷画廊无底座悬空透明水晶二十面体（皇家钴蓝阳极氧化铝棱框 + 冰青折射内核，配合独立 SVG 11 点钟地面焦散层同步呼吸缓浮）。
- `hero-optical-sculpture.webp`：官网落地页跨端协同展示雕塑（光学水晶棱镜 + 冷白陶瓷圆环 + 钴蓝金属节点，透明通道）。
- `chat-welcome-core.webp`：`/chat` 对话工作台欢迎屏中央棚拍主视觉（多层光学水晶棱镜球核 + 冷白陶瓷平衡环与浮碟，透明通道）。
- `models-dual-engine.webp`：`/models` 免费双引擎策展卡 & 落地页多模型支柱雕塑（交错透明水晶双核 + 钴蓝金属桥 + 翡翠绿精密核心销，透明通道）。
- `landing-rag-vault.webp`：落地页混合知识库支柱 & 知识库雕塑（三层悬浮光学水晶切片矩阵 + 钴蓝校准杆，透明通道）。
- `landing-dag-nodes.webp`：落地页智能体编排支柱 & DAG 雕塑（四组透明水晶拓扑节点 + 钴蓝精密导轨，透明通道）。

## 3. Typography & Iconography Rules
- **Display / Headings**: `Plus Jakarta Sans`, sans-serif — 字重 `600–800`，字距 `-0.02em` ~ `-0.03em`，`20px–22px` 主标题 / `14px–16px` 区块标题。
- **UI Body**: `Instrument Sans` 搭配系统中文无衬线栈（`"PingFang SC"`, `"Microsoft YaHei"`, sans-serif），`13px–14px`，行高 `1.5–1.6`（**禁止使用 `Inter`**）。
- **Telemetry / Code / IDs**: `JetBrains Mono`, monospace + `font-variant-numeric: tabular-nums` — 统一用于模型标识（如 `qiniu/glm-5.4`）、积分数值、Token 计数、`tr_xxx` Trace ID、瀑布耗时（`ms`）、文件大小与切片编号。
- **图标规范（v2.5 四层分级）**：通用 UI 统一采用 `lucide-vue-next`（`stroke-width="1.5"` 圆头瑞士风）；品牌/IM/OAuth 统一使用 `src/components/common/BrandIcon.vue` 正版矢量标；微可视化复用纯 SVG `MiniSparkline.vue` 等轻量组件；**严禁使用 Emoji**。

## 4. 全局骨架规范（1:1 对齐真实路由架构）
- **统一 56px 顶部导航栏 (`AppHeaderNav.vue`)**：
  - 左侧：原版 `logo.png` 品牌标识 + `ERJ Chat` 字标。
  - 中部：7 个模式 Tab **`聊天 | 图片 | 视频 | 语音 | 知识库 | 智能编排 | 模型广场`**，激活态统一为皇家钴蓝胶囊（`/models` 模型广场为全宽画廊工作台，无左侧对话栏）。
  - 右侧：带翠绿发光指示点的剩余积分胶囊 + 用户头像下拉菜单（7 项真实功能：`个人账户`、`模型管理 [仅超管]`、`智能助理`、`下载手机端`、`清空对话`、`更新与帮助`、`退出登录`）。
- **共享纯净左侧对话侧边栏 (`Sidebar.vue`，`/chat`、`/image`、`/video`、`/voice` 共用)**：
  - 顶部 `+ 新建对话` 统一采用**纯白微浮雕陶瓷描边钮**（把皇家钴蓝专注留给各工作台主行动 CTA），下方为分组对话历史列表（支持知识库绑定计数角标 `N 知识库` 与 hover `...` 重命名/删除）。
  - **严禁**在侧边栏底部堆砌 `记忆工坊`、`IM 通道状态`、历史搜索框或按创作类型分裂项目列表。

## 5. Motion & Interaction
- **GPU 合成动画**：优先动画 `transform`、`opacity`、`border-color`、`background-color`；缓动 `cubic-bezier(0.16, 1, 0.3, 1)`。
- **交互即时反馈**：命令栏胶囊切换、拖拽上传高亮框、Streaming 双控按钮（`停止生成` + `⚡ 即时干预 Steer`）、Artifact 四视口切换（`自适应 / 1200px / 768px / 375px`）需无卡顿切换。

## 6. Anti-Patterns（严禁事项）
- 禁止暗黑大色块、霓虹渐变、紫色发光阴影、纯黑 `#000000`。
- 禁止虚构未后端支持的控件（如视频的 `5秒/1080P/seed` 参数、生图的 `高保真`、知识库的 `CSV`、DAG 的 `导入模板/自动排版/三层记忆召回` 节点等）。
- 禁止出现任何订阅价格墙或付费升级按钮。
