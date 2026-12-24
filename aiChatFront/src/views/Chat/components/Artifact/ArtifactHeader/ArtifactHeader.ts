import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { message } from 'ant-design-vue'
import {
  ApartmentOutlined,
  CodeOutlined,
  FileImageOutlined,
  GlobalOutlined,
} from '@ant-design/icons-vue'
import { useArtifactStore } from '../../../stores/useArtifactStore'
import { downloadBlobFile, rasterizeSvgToPng } from '../../../utils/rasterizeSvg'

/** 常见代码语言的导出扩展名与 MIME 类型映射 */
const EXPORT_EXT_MAP: Record<string, { ext: string; mime: string }> = {
  html: { ext: 'html', mime: 'text/html;charset=utf-8' },
  svg: { ext: 'svg', mime: 'image/svg+xml;charset=utf-8' },
  mermaid: { ext: 'mmd', mime: 'text/vnd.mermaid;charset=utf-8' },
  markdown: { ext: 'md', mime: 'text/markdown;charset=utf-8' },
  md: { ext: 'md', mime: 'text/markdown;charset=utf-8' },
  typescript: { ext: 'ts', mime: 'text/typescript;charset=utf-8' },
  ts: { ext: 'ts', mime: 'text/typescript;charset=utf-8' },
  javascript: { ext: 'js', mime: 'text/javascript;charset=utf-8' },
  js: { ext: 'js', mime: 'text/javascript;charset=utf-8' },
  python: { ext: 'py', mime: 'text/x-python;charset=utf-8' },
  py: { ext: 'py', mime: 'text/x-python;charset=utf-8' },
  json: { ext: 'json', mime: 'application/json;charset=utf-8' },
  css: { ext: 'css', mime: 'text/css;charset=utf-8' },
  vue: { ext: 'vue', mime: 'text/x-vue;charset=utf-8' },
  sql: { ext: 'sql', mime: 'text/x-sql;charset=utf-8' },
  go: { ext: 'go', mime: 'text/x-go;charset=utf-8' },
  rust: { ext: 'rs', mime: 'text/x-rust;charset=utf-8' },
  java: { ext: 'java', mime: 'text/x-java;charset=utf-8' },
}

/** 产物工作区顶部工具栏版本切换、复制与导出逻辑 */
export function useArtifactHeader() {
  const artifactStore = useArtifactStore()
  const {
    artifactList,
    activeArtifact,
    activeVersionIndex,
    isMaximized,
    viewportMode,
    activeTab,
    currentVersion,
  } = storeToRefs(artifactStore)

  const hasMultipleVersions = computed(() => {
    return (activeArtifact.value?.versions?.length || 0) > 1
  })

  const versionOptions = computed(() => {
    const art = activeArtifact.value
    if (!art || !art.versions) return []
    return art.versions.map((v, index) => ({
      label: `v${v.version}${index === art.versions.length - 1 ? ' (最新)' : ''}`,
      value: index,
    }))
  })

  const getTypeIcon = (type: string) => {
    if (type.includes('html')) return GlobalOutlined
    if (type.includes('svg')) return FileImageOutlined
    if (type.includes('mermaid')) return ApartmentOutlined
    return CodeOutlined
  }

  const handleVersionChange = (val: unknown) => {
    artifactStore.selectVersion(Number(val))
  }

  const handleCopy = async () => {
    const content = currentVersion.value?.content || ''
    if (!content) return

    try {
      await navigator.clipboard.writeText(content)
      message.success('产物源码已复制到剪贴板')
    } catch {
      message.error('复制失败，请手动选择复制')
    }
  }

  const handleRequestIteration = () => {
    if (!activeArtifact.value) return
    artifactStore.requestIteration(activeArtifact.value.identifier)
    message.success('已将当前产物修改提示词填入输入框，请补充修改要求后发送')
  }

  const isGraphicArtifact = computed(() => {
    const type = (activeArtifact.value?.type || '').toLowerCase()
    const content = (currentVersion.value?.content || '').trim()
    return (
      type.includes('svg') ||
      type.includes('mermaid') ||
      content.startsWith('<svg') ||
      content.startsWith('graph ') ||
      content.startsWith('flowchart ')
    )
  })

  const isMermaid = computed(() => {
    const type = (activeArtifact.value?.type || '').toLowerCase()
    const content = (currentVersion.value?.content || '').trim()
    return (
      type.includes('mermaid') ||
      content.startsWith('graph ') ||
      content.startsWith('flowchart ')
    )
  })

  const handleExportSource = () => {
    const art = activeArtifact.value
    const version = currentVersion.value
    if (!art || !version) return

    const content = version.content || ''
    let extension = 'txt'
    let mimeType = 'text/plain;charset=utf-8'

    const lang = (version.language || art.language || '').toLowerCase()
    const type = art.type.toLowerCase()

    if (type.includes('html')) {
      extension = 'html'
      mimeType = 'text/html;charset=utf-8'
    } else if (type.includes('svg')) {
      extension = 'svg'
      mimeType = 'image/svg+xml;charset=utf-8'
    } else if (type.includes('mermaid')) {
      extension = 'mmd'
      mimeType = 'text/plain;charset=utf-8'
    } else if (EXPORT_EXT_MAP[lang]) {
      extension = EXPORT_EXT_MAP[lang].ext
      mimeType = EXPORT_EXT_MAP[lang].mime
    }

    const filename = `${art.identifier}-v${version.version}.${extension}`
    const blob = new Blob([content], { type: mimeType })
    downloadBlobFile(blob, filename)
    message.success(`已导出文件：${filename}`)
  }

  const handleExportPng = async () => {
    const art = activeArtifact.value
    const version = currentVersion.value
    if (!art || !version) return

    let svgString = ''
    if (isMermaid.value) {
      const svgEl = document.querySelector('.generic-preview-stage svg')
      svgString = svgEl ? svgEl.outerHTML : ''
      if (!svgString) {
        message.warning('Mermaid 图表尚在渲染中，请稍候重试导出')
        return
      }
    } else {
      svgString = version.content || ''
    }

    try {
      message.loading({ content: '正在生成 2x 高清 PNG 图片...', key: 'export-png' })
      const pngBlob = await rasterizeSvgToPng(svgString, { scale: 2, backgroundColor: '#ffffff' })
      const filename = `${art.identifier}-v${version.version}-2x.png`
      downloadBlobFile(pngBlob, filename)
      message.success({ content: `已成功导出高清图片：${filename}`, key: 'export-png' })
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : '未知错误'
      message.error({ content: `导出图片失败：${detail}`, key: 'export-png' })
    }
  }

  return {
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
  }
}
