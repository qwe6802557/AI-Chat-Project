import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import MiniSparkline from '../MiniSparkline.vue'

describe('MiniSparkline', () => {
  it('renders smooth bezier path, area fill, and data points for valid series', () => {
    const wrapper = mount(MiniSparkline, {
      props: {
        values: [3000, 2900, 2850, 2700, 2600, 2500, 2450],
      },
    })

    const paths = wrapper.findAll('path')
    expect(paths).toHaveLength(2)
    expect(paths[1]!.attributes('d')).toContain('C ')
    expect(wrapper.findAll('circle')).toHaveLength(7)
  })

  it('handles flat constant series without NaN coordinates', () => {
    const wrapper = mount(MiniSparkline, {
      props: {
        values: [2000, 2000, 2000],
      },
    })

    const d = wrapper.findAll('path')[1]!.attributes('d') ?? ''
    expect(d).not.toContain('NaN')
  })
})
