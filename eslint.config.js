import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Underscore-prefixed params are intentional unused placeholders (shim
    // signatures, worker fixtures) across src/, e2e/, scripts/ and tests/.
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }]
    }
  },
  {
    // Node helper scripts (not app code) use Node globals.
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        setTimeout: 'readonly'
      }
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
              group: [
                'fs',
                'node:fs',
                'node:fs/*',
                'fs/*',
                'better-sqlite3',
                'node:sqlite'
              ],
              message: 'Renderer never touches fs or the database directly. Use window.api.* via the HTTP transport.'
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
          message: 'Use @/domain/money.formatMoney() or @/domain/dates.formatISO() so formatting stays consistent.'
        },
        {
          selector: "CallExpression[callee.property.name=/^(toLocaleString|toLocaleDateString|toLocaleTimeString)$/]",
          message: 'Use @/domain/money.formatMoney() or @/domain/dates.formatISO() so formatting stays consistent.'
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
    // Domain money formatting owns the single Intl.NumberFormat call the rule points to.
    files: ['src/renderer/domain/money.ts'],
    rules: {
      'no-restricted-syntax': 'off'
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
