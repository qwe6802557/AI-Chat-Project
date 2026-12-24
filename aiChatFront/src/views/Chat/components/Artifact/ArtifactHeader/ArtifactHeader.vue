<template>
  <div class="artifact-header-container">
    <!-- 多产物 Tab 切换条（当会话中存在超过 1 个产物时显示） -->
    <div v-if="artifactList.length > 1" class="multi-artifact-tabs">
      <div
        v-for="item in artifactList"
        :key="item.identifier"
        class="artifact-tab-item"
        :class="{ active: item.identifier === activeArtifact?.identifier }"
        @click="artifactStore.openArtifact(item.identifier)"
      >
        <component :is="getTypeIcon(item.type)" class="tab-type-icon" />
        <span class="tab-title">{{ item.title }}</span>
        <span v-if="item.versions.length > 1" class="tab-version-tag">
          v{{ item.versions.length }}
        </span>
      </div>
    </div>

    <!-- 核心工具栏 -->
    <div class="toolbar-row">
      <div class="toolbar-left">
        <div class="artifact-meta">
          <span class="artifact-main-title">{{ activeArtifact?.title || '产物预览' }}</span>

          <!-- 版本下拉选择器 -->
          <div v-if="versionOptions.length > 1" class="version-select-wrapper">
            <a-select
              :value="activeVersionIndex"
              :options="versionOptions"
              size="small"
              class="version-select"
              :bordered="false"
              @change="handleVersionChange"
            />
          </div>
          <span v-else class="version-single-pill">v1</span>
        </div>
      </div>

      <div class="toolbar-center">
        <!-- 预览 / 源码分段切换 -->
        <div class="segmented-control">
          <button
            type="button"
            class="seg-btn"
            :class="{ active: activeTab === 'preview' }"
            @click="artifactStore.setActiveTab('preview')"
          >
            <EyeOutlined class="seg-icon" />
            <span>预览</span>
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: activeTab === 'code' }"
            @click="artifactStore.setActiveTab('code')"
          >
            <CodeOutlined class="seg-icon" />
            <span>源码</span>
          </button>
          <button
            v-if="hasMultipleVersions"
            type="button"
            class="seg-btn"
            :class="{ active: activeTab === 'diff' }"
            @click="artifactStore.setActiveTab('diff')"
          >
            <DiffOutlined class="seg-icon" />
            <span>差异对比</span>
          </button>
        </div>

        <!-- 视口模拟器（仅在预览 Tab 下展示） -->
        <div v-if="activeTab === 'preview'" class="viewport-device-toggle">
          <button
            type="button"
            class="device-btn"
            :class="{ active: viewportMode === 'responsive' }"
            title="自适应全宽"
            @click="artifactStore.setViewportMode('responsive')"
          >
            <ExpandOutlined />
          </button>
          <button
            type="button"
            class="device-btn"
            :class="{ active: viewportMode === 'desktop' }"
            title="桌面视口 (1200px)"
            @click="artifactStore.setViewportMode('desktop')"
          >
            <LaptopOutlined />
          </button>
          <button
            type="button"
            class="device-btn"
            :class="{ active: viewportMode === 'tablet' }"
            title="平板视口 (768px)"
            @click="artifactStore.setViewportMode('tablet')"
          >
            <TabletOutlined />
          </button>
          <button
            type="button"
            class="device-btn"
            :class="{ active: viewportMode === 'mobile' }"
            title="手机视口 (375px)"
            @click="artifactStore.setViewportMode('mobile')"
          >
            <MobileOutlined />
          </button>
        </div>
      </div>

      <div class="toolbar-right">
        <!-- 跨轮次提出修改 -->
        <button
          type="button"
          class="action-btn-iteration"
          title="基于当前版本在输入框预填修改指令"
          @click="handleRequestIteration"
        >
          <EditOutlined class="btn-icon" />
          <span>提出修改</span>
        </button>

        <div class="divider-v"></div>

        <!-- 复制代码 -->
        <button
          type="button"
          class="tool-btn"
          title="复制代码内容"
          @click="handleCopy"
        >
          <CopyOutlined />
        </button>

        <!-- 导出文件（SVG / Mermaid 专属矢量与高清 PNG 双通道下拉） -->
        <a-dropdown v-if="isGraphicArtifact" :trigger="['click']">
          <button
            type="button"
            class="tool-btn"
            title="导出选项"
          >
            <DownloadOutlined />
          </button>
          <template #overlay>
            <a-menu class="export-dropdown-menu">
              <a-menu-item key="source" @click="handleExportSource">
                <FileTextOutlined />
                <span>导出矢量源码 ({{ isMermaid ? '.mmd' : '.svg' }})</span>
              </a-menu-item>
              <a-menu-item key="png" @click="handleExportPng">
                <FileImageOutlined />
                <span>导出高清图片 (.png, 2x Retina)</span>
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>

        <button
          v-else
          type="button"
          class="tool-btn"
          title="导出下载"
          @click="handleExportSource"
        >
          <DownloadOutlined />
        </button>

        <div class="divider-v"></div>

        <!-- 全屏最大化切换 -->
        <button
          type="button"
          class="tool-btn"
          :title="isMaximized ? '退出全屏' : '全屏最大化'"
          @click="artifactStore.toggleMaximize()"
        >
          <FullscreenExitOutlined v-if="isMaximized" />
          <FullscreenOutlined v-else />
        </button>

        <!-- 关闭工作区 -->
        <button
          type="button"
          class="tool-btn close-btn"
          title="关闭工作区"
          @click="artifactStore.closeWorkspace()"
        >
          <CloseOutlined />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  CloseOutlined,
  CodeOutlined,
  CopyOutlined,
  DiffOutlined,
  DownloadOutlined,
  EditOutlined,
  ExpandOutlined,
  EyeOutlined,
  FileImageOutlined,
  FileTextOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  LaptopOutlined,
  MobileOutlined,
  TabletOutlined,
} from '@ant-design/icons-vue'
import { useArtifactHeader } from './ArtifactHeader'

defineOptions({
  name: 'ArtifactHeader',
})

const {
  artifactStore,
  artifactList,
  activeArtifact,
  activeVersionIndex,
  isMaximized,
  viewportMode,
  activeTab,
  hasMultipleVersions,
  versionOptions,
  isGraphicArtifact,
  isMermaid,
  getTypeIcon,
  handleVersionChange,
  handleCopy,
  handleRequestIteration,
  handleExportSource,
  handleExportPng,
} = useArtifactHeader()
</script>

<style scoped lang="scss" src="./ArtifactHeader.scss"></style>
