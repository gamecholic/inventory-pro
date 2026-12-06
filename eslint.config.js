import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Underscore-prefixed params are intentional unused placeholders (shim
    // signatures, worker fixtures) across server/, src/ and e2e/.
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }]
    }
  },
  {
    // Plain JS served as the service worker, not a module with DOM typings.
    files: ['src/renderer/pwa/sw.js'],
    languageOptions: {
      globals: {
        self: 'readonly',
        caches: 'readonly',
        fetch: 'readonly',
        Response: 'readonly',
        URL: 'readonly',
        Promise: 'readonly'
      }
    }
  },
  {
    files: ['src/renderer/**/*'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../main/*', '../../main/*', '**/main/*', '**/main/**', '@/../main/*', 'electron'],
              message: 'Renderer must not import main-process code. Use window.api.* via preload.'
            },
            {
              group: [
                'fs',
                'node:fs',
                'node:fs/*',
                'fs/*',
                'better-sqlite3',
                'bun:sqlite',
                'node:sqlite',
                'drizzle-orm',
                'drizzle-orm/*',
                'exceljs'
              ],
              message: 'Renderer never touches fs, the database, or Excel directly. Use window.api.* via preload.'
            }
          ]
        }
      ],
      // The HTTP transport (http-api.ts) and the restart health watch (restart.ts)
      // are the only renderer code allowed to touch the network directly.
      'no-restricted-globals': [
        'error',
        {
          name: 'fetch',
          message: 'Shop data goes through window.api.* (see http-api.ts). Raw fetch is only for the transport/health watch.'
        }
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "NewExpression[callee.object.name='Intl'][callee.property.name=/^(NumberFormat|DateTimeFormat|RelativeTimeFormat)$/]",
          message: 'Use shared/money.formatMoney() or shared/dates.formatISO() so formatting stays consistent.'
        },
        {
          selector: "CallExpression[callee.property.name=/^(toLocaleString|toLocaleDateString|toLocaleTimeString)$/]",
          message: 'Use shared/money.formatMoney() or shared/dates.formatISO() so formatting stays consistent.'
        },
        {
          selector: "Literal[value=/^#[0-9a-fA-F]{3,8}$/]",
          message: 'Use theme CSS vars / Tailwind tokens; hard-coded colors break dark mode (see docs/ui.md).'
        }
      ]
    }
  },
  {
    // Transport, service-worker and health-watch exceptions to the renderer fetch ban.
    files: [
      'src/renderer/lib/http-api.ts',
      'src/renderer/lib/restart.ts',
      'src/renderer/pwa/sw.js',
      'src/renderer/**/*.test.ts'
    ],
    rules: {
      'no-restricted-globals': 'off'
    }
  },
  {
    // shadcn primitives are vendored upstream code: their default formatters and
    // palette are part of the component contract, not app-level choices.
    files: ['src/renderer/components/ui/**/*'],
    rules: {
      'no-restricted-syntax': 'off'
    }
  }
)
