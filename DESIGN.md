# Design System: ERJ Chat Commercial Edition (Architectural Gallery Minimalism)

> **云端原型永久归档**: [ERJ Chat Commercial Redesign (Google Stitch)](https://stitch.google.com/projects/2716864981679666495) — 共 22 项画布资产（1 份设计系统 + 21 个规范页面/子态屏，含新增 `Screen 14A · ERJ Chat Model Plaza` 与 `Screen 14B · ERJ Chat Model Plaza Drawers & Personal Selector`）。

## 1. 产品定位与商业规范（硬约束）
- **统一品牌名**：全端统一使用 **`ERJ Chat`**（严禁出现 `AICHAT`、`ERJ CHAT`、`创作控制台` 等旧名称）。
- **商业模式**：**100% 免费开放使用** — 严禁任何定价表、订阅套餐层级（Pro / Enterprise）或“升级 / 充值”诱导按钮；保留透明的**积分账本（Credits）**配额体系与失败全额退还提示。
- **合规备案**：页脚与“关于弹窗”统一使用真实备案号 **`蜀ICP备2026054363号-1`**。
- **核心气质**：**Light Architectural Gallery Minimalism（浅色建筑画廊极简主义）** — 高克制留白、1px 极细物理边界、单一 Cobalt Blue 主强调色、冷静工程遥测排版。

## 2. Color Palette & Tokens
| Token 角色 | 色值 | 用途 |
| :--- | :--- | :--- |
| Primary Canvas | `#F8FAFC` | 主画布底色、抽屉内嵌代码/文本井背景 |
| Pure Surface | `#FFFFFF` | 卡片、侧边栏、弹框、命令栏底座、表格容器 |
| Surface Subtle | `#F1F5F9` | 分段 Tab 轨道（Segmented Track）、次级分割线 |
| Hairline Border | `#E2E8F0` | 全局 1px 边框、抽屉与导航分割线 |
| Ink Primary | `#0F172A` | 主标题、核心指标数字、激活标签文字（**禁用 `#000000`**） |
| Ink Secondary | `#1E293B` | 正文段落、表格单元格内容 |
| Ink Muted | `#64748B` | 辅助说明、占位提示、时间戳与次级标签 |
| Ink Subtle | `#94A3B8` | 弱化图标、输入 placeholder |
| Accent Cobalt | `#2563EB` | 全站唯一主强调色（Hover `#1D4ED8`）：主 CTA、激活导航、焦点环 |
| Accent Soft | `#EFF6FF` | 选中态卡片/会话背景、引用高亮背景（配合 `#BFDBFE` 边框） |
| Status Mint | `#10B981` | 完成状态、SLA 达标、高置信度标签、退费确认（柔底 `#ECFDF5`） |
| Status Amber | `#F59E0B` | 中止态、故障转移提示、警告日志（柔底 `#FFFBEB`） |
| Status Coral | `#EF4444` | 危险删除、高危工具审批（HITL）、解析/执行失败（柔底 `#FEF2F2`） |

## 3. Typography Rules
- **Display / Headings**: `Plus Jakarta Sans`, sans-serif — 字重 `600`，字距 `-0.02em`，`20px–22px` 主标题 / `14px–16px` 区块标题。
- **UI Body**: `Instrument Sans` 搭配系统中文无衬线栈（`"PingFang SC"`, `"Microsoft YaHei"`, sans-serif），`13px–14px`，行高 `1.5–1.6`（**禁止使用 `Inter`**）。
- **Telemetry / Code / IDs**: `JetBrains Mono`, monospace — 统一用于模型标识（如 `qiniu/glm-5.4`）、积分数值、Token 计数、`tr_xxx` Trace ID、瀑布耗时（`ms`）、文件大小与切片编号。
- **图标规范**：仅允许细线条单色线性矢量图标（1.5px stroke），**严禁使用 Emoji**。

## 4. 全局骨架规范（1:1 对齐真实路由架构）
- **统一 56px 顶部导航栏 (`AppHeaderNav.vue`)**：
  - 左侧：极简几何节点 Logo + `ERJ Chat` 字标。
  - 中部：7 个模式 Tab **`聊天 | 图片 | 视频 | 语音 | 知识库 | 智能编排 | 模型广场`**（`/models` 模型广场为全宽画廊工作台，无左侧对话栏）。
  - 右侧：剩余积分胶囊 + 用户头像下拉菜单（7 项真实功能：`个人账户`、`模型管理 [仅超管]`、`智能助理`、`下载手机端`、`清空对话`、`更新与帮助`、`退出登录`）。
- **共享纯净左侧对话侧边栏 (`Sidebar.vue`，`/chat`、`/image`、`/video`、`/voice` 共用)**：
  - 仅包含 Cobalt Blue `+ 新建对话` 主按钮 + 分组对话历史列表（支持知识库绑定计数角标 `N 知识库` 与 hover `...` 重命名/删除）。
  - **严禁**在侧边栏底部堆砌 `记忆工坊`、`IM 通道状态`、历史搜索框或按创作类型分裂项目列表。

## 5. Motion & Interaction
- **GPU 合成动画**：优先动画 `transform`、`opacity`、`border-color`、`background-color`；缓动 `cubic-bezier(0.16, 1, 0.3, 1)`。
- **交互即时反馈**：命令栏胶囊切换、拖拽上传高亮框、Streaming 双控按钮（`停止生成` + `⚡ 即时干预 Steer`）、Artifact 四视口切换（`自适应 / 1200px / 768px / 375px`）需无卡顿切换。

## 6. Anti-Patterns（严禁事项）
- 禁止暗黑大色块、霓虹渐变、紫色发光阴影、纯黑 `#000000`。
- 禁止虚构未后端支持的控件（如视频的 `5秒/1080P/seed` 参数、生图的 `高保真`、知识库的 `CSV`、DAG 的 `导入模板/自动排版/三层记忆召回` 节点等）。
- 禁止出现任何订阅价格墙或付费升级按钮。
