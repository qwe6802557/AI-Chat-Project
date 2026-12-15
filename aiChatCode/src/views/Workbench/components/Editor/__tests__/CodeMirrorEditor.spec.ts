import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import CodeMirrorEditor from '../CodeMirrorEditor.vue'

describe('CodeMirrorEditor', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('挂载与更新 revealTarget 时定位目标行并施加行高亮类', async () => {
    const sampleDoc = Array.from({ length: 20 }, (_, i) => `const line${i + 1} = ${i + 1}`).join('\n')
    const wrapper = mount(CodeMirrorEditor, {
      props: {
        modelValue: sampleDoc,
        filePath: 'src/demo.ts',
        revealTarget: { line: 5, endLine: 6, seq: 1 },
      },
    })

    const initialHighlighted = wrapper.findAll('.cm-jump-highlight-line')
    expect(initialHighlighted.length).toBeGreaterThanOrEqual(1)

    await wrapper.setProps({
      revealTarget: { line: 12, seq: 2 },
    })

    const nextHighlighted = wrapper.findAll('.cm-jump-highlight-line')
    expect(nextHighlighted.length).toBe(1)
    expect(nextHighlighted[0].text()).toContain('const line12 = 12')
    wrapper.unmount()
  })
})
