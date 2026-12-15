// @vitest-environment node
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseSkillMarkdown } from '../skills/skill-frontmatter.parser'
import { SkillRegistryService } from '../skills/skill-registry.service'

describe('SkillRegistryService & Frontmatter Parser', () => {
  let tmpWorkspace = ''
  let tmpGlobal = ''

  beforeEach(async () => {
    tmpWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-skill-ws-'))
    tmpGlobal = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-skill-global-'))
  })

  afterEach(async () => {
    if (tmpWorkspace) await fs.rm(tmpWorkspace, { recursive: true, force: true })
    if (tmpGlobal) await fs.rm(tmpGlobal, { recursive: true, force: true })
  })

  it('严格解析合法 Frontmatter，并在缺失必填字段或语法破损时返回明确诊断', () => {
    const valid = parseSkillMarkdown(
      [
        '---',
        'name: vue-audit',
        'description: >-',
        '  审计 Vue 3 组件的性能瓶颈与内存泄漏风险',
        'mode: plan',
        'tags: [vue, audit]',
        '---',
        '# 执行清单',
        '- 检查未销毁的定时器',
      ].join('\n'),
    )
    expect(valid.ok).toBe(true)
    if (valid.ok) {
      expect(valid.data.name).toBe('vue-audit')
      expect(valid.data.description).toBe('审计 Vue 3 组件的性能瓶颈与内存泄漏风险')
      expect(valid.data.mode).toBe('plan')
      expect(valid.data.tags).toEqual(['vue', 'audit'])
      expect(valid.data.body).toContain('# 执行清单')
    }

    const missingDesc = parseSkillMarkdown('---\nname: bad-skill\n---\n正文')
    expect(missingDesc.ok).toBe(false)
    if (!missingDesc.ok) {
      expect(missingDesc.reason).toContain('description')
    }

    const invalidName = parseSkillMarkdown('---\nname: Bad Name!\ndescription: test\n---\n正文')
    expect(invalidName.ok).toBe(false)
  })

  it('支持工作区 .agents/skills 与全局技能合并、工作区同名覆盖、非法诊断记录及 Stage 2 沙箱加载', async () => {
    const globalSkillDir = path.join(tmpGlobal, 'shared-skill')
    await fs.mkdir(globalSkillDir, { recursive: true })
    await fs.writeFile(
      path.join(globalSkillDir, 'SKILL.md'),
      '---\nname: shared-skill\ndescription: 全局默认版本\n---\n全局正文',
      'utf8',
    )

    const globalOnlyDir = path.join(tmpGlobal, 'global-only')
    await fs.mkdir(globalOnlyDir, { recursive: true })
    await fs.writeFile(
      path.join(globalOnlyDir, 'SKILL.md'),
      '---\nname: global-only\ndescription: 全局独有技能\n---\n仅全局正文',
      'utf8',
    )

    const wsSkillDir = path.join(tmpWorkspace, '.agents', 'skills', 'shared-skill')
    await fs.mkdir(path.join(wsSkillDir, 'references'), { recursive: true })
    await fs.writeFile(
      path.join(wsSkillDir, 'SKILL.md'),
      '---\nname: shared-skill\ndescription: 工作区覆盖版本\nmode: ask\n---\n# 工作区规则\n严禁兜底代码',
      'utf8',
    )
    await fs.writeFile(
      path.join(wsSkillDir, 'references', 'checklist.md'),
      '1. 检查未使用的导入\n2. 核对类型收窄',
      'utf8',
    )

    const brokenDir = path.join(tmpWorkspace, '.agents', 'skills', 'broken-skill')
    await fs.mkdir(brokenDir, { recursive: true })
    await fs.writeFile(path.join(brokenDir, 'SKILL.md'), '缺少 frontmatter 头部', 'utf8')

    const registry = new SkillRegistryService({ globalSkillsRoot: tmpGlobal })
    const snapshot = await registry.scan(tmpWorkspace)

    expect(snapshot.skills).toHaveLength(2)
    expect(snapshot.skills[0]).toMatchObject({
      name: 'shared-skill',
      scope: 'workspace',
      description: '工作区覆盖版本',
      mode: 'ask',
      resourceFiles: ['references/checklist.md'],
    })
    expect(snapshot.skills[1]).toMatchObject({
      name: 'global-only',
      scope: 'global',
    })
    expect(snapshot.diagnostics).toHaveLength(1)
    expect(snapshot.diagnostics[0].relativePath).toContain('broken-skill/SKILL.md')

    const detail = await registry.loadSkillDetail('shared-skill')
    expect(detail.body).toContain('严禁兜底代码')
    expect(detail.resourceFiles).toEqual(['references/checklist.md'])

    const resource = await registry.loadSkillResource(
      'shared-skill',
      'references/checklist.md',
    )
    expect(resource.content).toContain('检查未使用的导入')

    await expect(
      registry.loadSkillResource('shared-skill', '../../../etc/passwd'),
    ).rejects.toThrow('安全拦截')
  })

  it('支持多全局目录按优先级叠加（如 Antigravity 全局技能目录 + ERJ 全局目录 + 工作区覆盖）', async () => {
    const agyGlobal = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-skill-agy-'))
    try {
      const readSkillDir = path.join(agyGlobal, 'read-aichat')
      await fs.mkdir(readSkillDir, { recursive: true })
      await fs.writeFile(
        path.join(readSkillDir, 'SKILL.md'),
        '---\nname: read-aichat\ndescription: 读取云笔记上下文\n---\n# read-aichat',
        'utf8',
      )

      const overrideDir = path.join(tmpGlobal, 'read-aichat')
      await fs.mkdir(overrideDir, { recursive: true })
      await fs.writeFile(
        path.join(overrideDir, 'SKILL.md'),
        '---\nname: read-aichat\ndescription: ERJ 覆盖版本\n---\n# override',
        'utf8',
      )

      const registry = new SkillRegistryService({
        globalSkillsRoots: [
          { dir: agyGlobal, displayBase: '~/.gemini/config/skills' },
          { dir: tmpGlobal, displayBase: '~/.erj-code/skills' },
        ],
      })
      const snapshot = await registry.scan(tmpWorkspace)
      expect(snapshot.skills).toHaveLength(1)
      expect(snapshot.skills[0]).toMatchObject({
        name: 'read-aichat',
        scope: 'global',
        description: 'ERJ 覆盖版本',
        relativePath: '~/.erj-code/skills/read-aichat/SKILL.md',
      })
    } finally {
      await fs.rm(agyGlobal, { recursive: true, force: true })
    }
  })
})
