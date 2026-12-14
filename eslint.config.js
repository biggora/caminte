/**
 * ESLint configuration
 *
 * The rules follow the conventions of the code: ES2015 and later in new code,
 * strict equality, curly braces around every block, no eval. Layout is left
 * to Prettier.
 */

const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
    {
        ignores: [
            'node_modules/',
            'coverage/',
            'coverage-integration/',
            '.nyc_output/',
            'dist/'
        ]
    },

    js.configs.recommended,

    {
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: Object.assign({}, globals.node)
        },
        rules: {
            // Possible errors
            'no-console': 'off',
            'no-unused-vars': ['warn', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
                caughtErrorsIgnorePattern: '^_'
            }],

            // Best practices
            'curly': ['error', 'all'],
            'eqeqeq': ['error', 'always', { null: 'ignore' }],
            'no-eval': 'error',
            'no-implied-eval': 'error',
            'no-new-func': 'error',
            'no-throw-literal': 'error',
            'no-extend-native': 'error',

            // Variables and ES2015. `var` is what most of the older adapters
            // are written with; `prefer-const` stays a warning
            'no-var': 'off',
            'prefer-const': 'warn',
            'no-duplicate-imports': 'error'
        }
    },

    {
        // tests run the way Mocha and Should describe them. Some of the older
        // test files list the Mocha globals in a `/*global … */` comment; that
        // is not a second declaration of a global
        files: ['test/**/*.js'],
        languageOptions: {
            sourceType: 'script',
            globals: Object.assign({}, globals.node, globals.mocha)
        },
        rules: {
            'no-unused-vars': 'off',
            'no-var': 'off',
            'no-redeclare': ['error', { builtinGlobals: false }]
        }
    },

    {
        // the HTTP adapter runs in a browser page, where jQuery is a global
        files: ['lib/adapters/http.js'],
        languageOptions: {
            globals: Object.assign({}, globals.node, { $: 'readonly' })
        }
    }
];
