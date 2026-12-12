import { globalIgnores } from 'eslint/config'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'

export default defineConfigWithVueTs(
  {
    name: 'erj-code/files-to-lint',
    files: ['**/*.{ts,mts,vue}'],
  },
  globalIgnores([
    '**/dist/**',
    '**/dist-electron/**',
    '**/release/**',
    '**/coverage/**',
    '**/test-results/**',
    '**/playwright-report/**',
  ]),
  pluginVue.configs['flat/essential'],
  vueTsConfigs.recommended,
  {
    name: 'erj-code/strict-unused',
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
)
