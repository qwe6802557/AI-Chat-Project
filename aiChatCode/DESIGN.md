# Design System: ERJ Code V2 (Floating Bento Islands · Dual Theme)

## 1. Visual Theme & Atmosphere
ERJ Code V2 采用原创 **「悬浮微立体 Bento 岛屿架构（Floating Bento Islands）」**，同步支持 **光学曜石深色（Optical Obsidian Dark）** 与 **瑞士陶瓷浅色（Swiss Ceramic Light）** 双主题，以及跟随系统三态热切换：
- **深色主题**：沉降曜石底托 `#07080A`、侧栏 `#0B0D12`、14px 圆角主舞台悬浮岛 `#0D0F14`、Bento 卡片与悬浮指挥舱 `#11141B`、发丝边框 `#1E222B` 与顶部镜面高光折射边 `inset 0 1px 0 rgba(255,255,255,0.055)`，唯一主强调色 `#2F71E3`。
- **浅色主题**：沉降陶瓷冷灰底托 `#F1F5F9`、纯白 14px 圆角悬浮岛 `#FFFFFF`、代码/终端内凹井 `#F8FAFC`、发丝边框 `#E5E7EB` 与顶部高光 `inset 0 1px 0 rgba(255,255,255,0.96)`，唯一主强调色 `#2F75C3`。

## 2. Diff & Code Review Semantics
- **3px 左侧光学导轨 Diff**：彻底摒弃整片刺眼深红/深绿背景块，统一采用 `3px` 翡翠绿 `#10B981` / 柔珊瑚红 `#F43F5E` 左侧导轨与 6%–8% 通透低饱和底纹，搭配左对齐中文微晶按钮 **`采纳块`** / **`还原`**。
- **字体栈**：Display `Plus Jakarta Sans`、UI Body `Instrument Sans` + 中文无衬线栈、Code/Diff/Telemetry `JetBrains Mono` + `tabular-nums`。
- **图标与品牌**：复用网页端真实青蓝无限符号 `∞` 神经气泡 `logo.png`（`ErjBrandLogo`），全站统一 `lucide-vue-next`（`stroke-width="1.5"–"1.7"`）。

## 3. Two-State Agent-First Architecture
- **形态一 · 全景协同（`overview`）**：左侧项目与能力中枢（`工作区检索` / `MCP 与技能中心` / `模型与自有 Key` / 置顶与多项目任务树 / 透明积分余额） + 中央宽幅 Agent 协同悬浮主岛（内联柔和 Diff 卡片、HITL 审批卡、底部悬浮全遥测输入舱 `Agent | Plan | Ask` + `云端/BYOK` + 环形上下文仪 + 耗材微账单） + 右侧 Bento 任务指挥舱（2×2 快捷工程磁贴、Checkpoint 时间轴回滚、后台进程与网关状态、任务步骤进度矩阵）。
- **形态二 · 分屏审查（`split`）**：左窄栏项目会话 + 中左实时 Agent 协同微调流 + 右侧沉浸式分屏 CodeMirror 6 Diff 与 Git 交付大岛（多标签页、Checkpoint 回滚、`AI 生成提交说明`、`提交 Commit`、贴底 `node-pty` 校验条与可切换的已暂存/未暂存 Git 文件树）。

## 4. Anti-Patterns (Banned)
- 严禁 Emoji、严禁 `Inter`、严禁暗紫霓虹、严禁商业付费墙、严禁无真实状态或后端支撑的假按钮与死数据。
