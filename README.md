# AI-Chat-Project

一个面向多端协同的全栈 AI 对话与智能体工作台，提供 Web 浏览器端、Electron 桌面端（Windows / macOS / Linux）以及 Flutter 移动端（Android / iOS）。

## 简介

项目采用前后端分离与计算隔离架构：

- **aiChatFront**：Web 与桌面端应用，负责对话交互、知识库管理、可视化工作流编排、链路观测及多媒体创作。
- **aiChatMobile**：跨平台原生移动客户端，覆盖移动场景下的对话、语音交互、知识库检索与热更新分发。
- **aiChatNode**：后端服务，拆分为 API 进程与独立队列 Worker 进程，承担流式对话调度、工具执行、异步文档解析、记忆提取与计费账本。

## 界面预览

在线体验：[aichat.yanggenbwebsite.site](https://aichat.yanggenbwebsite.site/)

![产品首页](assets/screenshots/landing.png)

| 多模态对话工作台 | RAG 知识库与混合检索 |
| :---: | :---: |
| ![多模态对话工作台](assets/screenshots/chat.png) | ![RAG 知识库与混合检索](assets/screenshots/knowledge.png) |

| 可视化 DAG 工作流编排 | 全链路观测（Trace） |
| :---: | :---: |
| ![可视化 DAG 工作流编排](assets/screenshots/workflow.png) | ![全链路观测](assets/screenshots/trace.png) |

## 主要功能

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
| 移动端 | Flutter、Dart、Riverpod、GoRouter、Dio、Hive、Shorebird |
| 后端服务 | NestJS、TypeScript、TypeORM、BullMQ、Swagger |
| 数据与基础设施 | PostgreSQL（pgvector）、Redis、Docker Compose、Nginx、PM2 |

## 目录结构

```text
aiChatProjects/
├── aiChatFront/          # Vue 3 Web 前端与 Electron 桌面端
├── aiChatMobile/         # Flutter 移动端（Android / iOS）
├── aiChatNode/           # NestJS 后端（API 服务与独立 Worker）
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

# 2. 安装移动端依赖（可选）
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

# 启动后端与 Electron 桌面端
npm run dev:electron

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

# 桌面端打包（Windows / macOS / Linux）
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

- 前端构建产物位于 `aiChatFront/dist`，使用 Nginx 等反向代理时建议为流式接口（如 `/chat/`）关闭响应缓冲（`proxy_buffering off`）。
- 后端支持通过环境变量 `APP_PROCESS_ROLE`（`api` / `worker` / `all`）拆分 API 进程与队列 Worker 进程，首次上线或升级前执行数据库迁移（`npm --prefix aiChatNode run migration:run`）。

## License

MIT
