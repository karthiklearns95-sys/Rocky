import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

// Rocky's window (ui/) runs in the browser; everything else (brain, tools, voice, scripts, tests,
// Electron main) runs in Node. Applying browser globals to Node files used to report 71 false
// "process is not defined" errors, which hid real ones.
// House rules: a name starting with "_" is deliberately unused, and an empty catch means "ignore this
// error on purpose" (used for best-effort clean-up throughout).
const houseRules = {
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
  'no-empty': ['error', { allowEmptyCatch: true }],
}

export default defineConfig([
  globalIgnores(['dist', 'coverage', 'data', 'bin', 'node_modules']),
  {
    files: ['ui/**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: houseRules,
  },
  {
    files: ['**/*.{js,mjs}'],
    ignores: ['ui/**'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node, sourceType: 'module' },
    rules: houseRules,
  },
  {
    files: ['**/*.cjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node, sourceType: 'commonjs' },
    rules: houseRules,
  },
])
