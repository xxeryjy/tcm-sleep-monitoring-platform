import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import pluginVue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const 项目源码 = [
  'src/**/*.{ts,vue}',
  'server/**/*.{js,mjs,cjs}',
  'tests/**/*.{js,mjs,cjs}',
  'vite.config.ts',
  'eslint.config.js',
];

export default defineConfig([
  globalIgnores(['.agents/**', '.scratch/**', 'artifacts/**', 'data/**', 'dist/**', 'node_modules/**']),
  {
    files: 项目源码,
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      ...pluginVue.configs['flat/essential'],
    ],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
  },
  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
      },
    },
  },
  {
    files: ['src/**/*.{ts,vue}'],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['server/**/*.{js,mjs,cjs}', 'tests/**/*.{js,mjs,cjs}', 'vite.config.ts', 'eslint.config.js'],
    languageOptions: {
      globals: globals.node,
    },
  },
]);
