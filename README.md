# AI-Chat-Project

一个面向多端协同的全栈 AI 对话与智能体工程平台，涵盖 Web 端、Electron 桌面端、**ERJ Code 桌面编码智能体**以及 Flutter 移动端（Android / iOS）。

## 简介

项目采用多端协同与计算隔离架构：

- **aiChatFront**：Web 与桌面端对话应用，负责多模态对话、知识库管理、可视化工作流编排、链路观测及多媒体创作。
- **aiChatCode（ERJ Code）**：独立 Electron 桌面编码智能体工作台，通过本地 `UtilityProcess` 运行时直接操作工作区源码、终端、Git Diff、MCP 工具与工程技能。
- **aiChatMobile**：跨平台原生移动客户端，覆盖移动场景下的对话、语音交互、知识库检索与热更新分发。
- **aiChatNode**：NestJS 后端服务，拆分为 API 进程与独立队列 Worker 进程，承担流式对话调度、编码网关、异步文档解析、记忆提取与积分账本。
- **packages/erj-shared**：跨端共享类型定义、设计令牌与通用协议包。

## 界面预览

在线体验：[aichat.yanggenbwebsite.site](https://aichat.yanggenbwebsite.site/)

![产品首页](assets/screenshots/landing.png)

| 多模态对话工作台 | RAG 知识库与混合检索 |
| :---: | :---: |
| ![多模态对话工作台](assets/screenshots/chat.png) | ![RAG 知识库与混合检索](assets/screenshots/knowledge.png) |

| 可视化 DAG 工作流编排 | 全链路观测（Trace） |
| :---: | :---: |
| ![可视化 DAG 工作流编排](assets/screenshots/workflow.png) | ![全链路观测](assets/screenshots/trace.png) |

| ERJ Code 全景编码工作台（深色） | ERJ Code 分屏 Diff 审查（浅色） |
| :---: | :---: |
| ![ERJ Code 全景编码工作台](assets/screenshots/erj-code-workbench.png) | ![ERJ Code 分屏 Diff 审查](assets/screenshots/erj-code-diff.png) |

## ERJ Code 桌面编码智能体

`aiChatCode`（**ERJ Code**）是面向本地仓库开发与重构场景打造的独立桌面编码工作台，与主站账号、模型目录和积分体系无缝互通，同时支持自有 Key（BYOK）：

- **本地代理运行时与多模式编排**：基于 Electron 独立 `UtilityProcess` 运行本地 Agent 循环，提供 **Agent（自主编码）/ Plan（只读规划）/ Ask（代码问答）** 三种模式及双模型编排（规划与执行模型分离），支持流式执行中的实时干预（Steer）。
- **可控改写、快照与分屏 Diff 审查**：内置 `ripgrep` 检索、精准源码编辑、集成终端（`node-pty` + `xterm.js`）及写后静态诊断自愈门禁；每次写盘自动创建文件快照（Checkpoint）支持一键回滚，并配备 CodeMirror 6 分屏 Diff 审查与 **严格确认 / 受控审批 / 完全访问** 三档持久化权限策略。
- **开放工具生态（MCP + 渐进式技能）**：内置真实 MCP 客户端管理器（支持 `stdio` / `Streamable HTTP` / `SSE` 动态发现并注册外部工具）以及 `.agents/skills/*/SKILL.md` 两阶段按需加载技能引擎。
- **极简原生桌面体验**：支持深浅双主题与可拖拽多栏布局，提供实时上下文窗口分项监控、多项目会话置顶分组及自动更新检测。

## 主站主要功能

- **多模态对话**：支持 SSE 流式输出、深度思考过程展示、图片与文档附件解析、联网检索及 Markdown/代码高亮；推理任务与 HTTP 连接解耦，切换会话、刷新页面或弱网断连后可自动续传，并支持多会话后台并发。
- **智能体与工具执行**：内置多类工具插件，支持高危操作人工审批、流式生成过程中的实时干预（Steer）、代码沙箱与交互式 Artifact 预览、电子表格分析以及演示文稿（PPT / HTML）生成与编辑。
- **知识库与长期记忆**：支持常见文档及 PDF 的异步解析与分块，结合向量与全文混合检索提供带引用溯源的问答；支持基于历史对话异步提取用户画像与日常记忆。
- **多媒体创作**：内置文生图、视频生成、语音合成（TTS）及语音输入模块，支持任务状态追踪与结果预览下载。
- **模型管理与积分账本**：提供多模型统一接入、模型广场筛选对比与个人偏好排序；内置按次与按量预占结算机制及完整积分流水。
- **工作流编排与可观测性**：提供可视化 DAG 工作流画布与调试能力，记录请求级 Trace/Span 耗时与 Token 消耗；支持第三方即时通讯机器人接入及标准对话协议网关。
- **账户与权限管理**：支持账号密码、第三方 OAuth 登录、图形与邮件验证码、JWT 鉴权及基于角色的权限控制。

## 技术栈

| 模块 | 主要技术 |
| :--- | :--- |
| Web / 桌面端 | Vue 3、TypeScript、Vite、Pinia、Vue Router、Ant Design Vue、Vue Flow、Electron |
| ERJ Code 编码端 | Electron、Vue 3、TypeScript、CodeMirror 6、xterm.js、node-pty、@vscode/ripgrep、MCP SDK |
| 移动端 | Flutter、Dart、Riverpod、GoRouter、Dio、Hive、Shorebird |
| 后端服务 | NestJS、TypeScript、TypeORM、BullMQ、Swagger |
| 数据与基础设施 | PostgreSQL（pgvector）、Redis、Docker Compose、Nginx、PM2 |

## 目录结构

```text
AI-Chat-Project/
├── aiChatFront/          # Vue 3 Web 前端与主站 Electron 桌面端
├── aiChatCode/           # ERJ Code 独立桌面编码智能体工作台
├── aiChatMobile/         # Flutter 移动端（Android / iOS）
├── aiChatNode/           # NestJS 后端（API 服务、编码网关与独立 Worker）
├── packages/erj-shared/  # 跨端共享类型与设计令牌包
├── assets/screenshots/   # README 界面预览截图
├── .github/workflows/    # CI 检查与多端构建流水线
└── package.json          # 根目录并发开发脚本
```

## 本地开发

### 环境要求

- Node.js `>= 20.19.0`（推荐 `>= 22.12.0`）
- PostgreSQL `>= 15`（需启用 `pgvector` 扩展）
- Redis `>= 7`
- Flutter `>= 3.24.0` / Dart `>= 3.5.0`（仅开发移动端时需要）

本地开发前需先启动 PostgreSQL（含 `pgvector` 扩展）与 Redis 服务。

### 安装与配置

```bash
# 1. 安装后端与 Web 前端依赖
npm run setup

# 2. 安装 ERJ Code 桌面编码端依赖（可选）
npm run setup:code

# 3. 安装移动端依赖（可选）
cd aiChatMobile && flutter pub get
```

复制后端环境变量模板并按需填写数据库、Redis、鉴权密钥及模型服务参数：

```bash
cp aiChatNode/.env.example aiChatNode/.env
```

### 启动服务

```bash
# 同时启动后端与 Web 前端
npm run dev

# 启动后端与主站 Electron 桌面端
npm run dev:electron

# 启动后端与 ERJ Code 桌面编码智能体
npm run dev:code

# 启动 Flutter 移动端
npm run dev:mobile

# 分端单独启动
npm run dev:backend
npm run dev:frontend

# 启动独立异步队列 Worker（知识库解析与记忆提取）
npm --prefix aiChatNode run start:worker
```

默认本地访问地址：

- Web 前端：`http://localhost:5173`
- 后端 API：`http://localhost:3000`
- 接口文档：`http://localhost:3000/api-docs`

## 测试与构建

```bash
# 后端构建与测试
npm --prefix aiChatNode run build
npm --prefix aiChatNode test

# 前端类型检查、测试与构建
npm --prefix aiChatFront run type-check
npm --prefix aiChatFront test
npm --prefix aiChatFront run build:web

# ERJ Code 类型检查、单测与桌面安装包构建
npm --prefix aiChatCode run type-check
npm --prefix aiChatCode run test
npm --prefix aiChatCode run build:win

# 主站桌面端打包（Windows / macOS / Linux）
npm --prefix aiChatFront run build:win
npm --prefix aiChatFront run build:mac
npm --prefix aiChatFront run build:linux

# 移动端静态分析、测试与打包
cd aiChatMobile
flutter analyze
flutter test
flutter build apk --release
```

## 部署说明

- 前端构建产物位于 `aiChatFront/dist`，使用 Nginx 等反向代理时建议为流式接口（如 `/chat/`、`/code-gateway/`）关闭响应缓冲（`proxy_buffering off`）。
- 后端支持通过环境变量 `APP_PROCESS_ROLE`（`api` / `worker` / `all`）拆分 API 进程与队列 Worker 进程，首次上线或升级前执行数据库迁移（`npm --prefix aiChatNode run migration:run`）。

## License

MIT
