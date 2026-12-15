import type { ILocalTool } from './tool.interface'

/**
 * 渐进式技能 Stage 2 只读工具：按需加载 SKILL.md 完整指南或附属参考文档
 */
export const loadSkillTool: ILocalTool = {
  name: 'load_skill',
  title: '加载工程技能指南',
  readonly: true,
  source: 'skill',
  definition: {
    type: 'function',
    function: {
      name: 'load_skill',
      description:
        '按需读取指定工作区或全局工程技能（SKILL.md）的完整执行规范，或读取该技能目录下的附属参考文件。',
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: '系统提示词技能索引中列出的技能名称（name）',
          },
          resourcePath: {
            type: 'string',
            description: '可选，技能目录下的附属参考文档相对路径（如 references/guide.md）',
          },
        },
        required: ['name'],
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.skillRegistry) {
      return {
        ok: false,
        summary: '技能引擎未初始化',
        content: '当前运行时未启用 SkillRegistryService',
      }
    }

    const name = typeof args.name === 'string' ? args.name.trim() : ''
    if (!name) {
      return {
        ok: false,
        summary: '缺少技能名称参数 name',
        content: '调用 load_skill 时必须传入非空的 name 参数',
      }
    }

    const resourcePath =
      typeof args.resourcePath === 'string' && args.resourcePath.trim()
        ? args.resourcePath.trim()
        : undefined

    try {
      if (resourcePath) {
        const res = await ctx.skillRegistry.loadSkillResource(name, resourcePath)
        return {
          ok: true,
          summary: `${name} · ${res.relativePath}`,
          content: `[技能 ${name} 附属参考文档: ${res.relativePath}]\n\n${res.content}`,
        }
      }

      const detail = await ctx.skillRegistry.loadSkillDetail(name)
      const resourcesNote =
        detail.resourceFiles.length > 0
          ? `\n\n[可按需通过 load_skill(name="${detail.summary.name}", resourcePath="...") 读取的附属文件]: ${detail.resourceFiles.join(', ')}`
          : ''

      return {
        ok: true,
        summary: `已载入技能 ${detail.summary.name} (${detail.summary.scope})`,
        content: `# 技能指南：${detail.summary.name}\n来源：${detail.summary.relativePath}\n\n${detail.body}${resourcesNote}`,
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        summary: msg,
        content: msg,
      }
    }
  },
}
