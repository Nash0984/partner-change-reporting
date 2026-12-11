const gts = require('gts');
const ignores = require('gts/eslint.ignores.js');

module.exports = [
  {
    ignores: [...ignores, '**/dist/', '**/.expo/', '**/expo-env.d.ts'],
  },
  ...gts,
  {
    files: [
      'artifacts/**/*.ts',
      'artifacts/**/*.tsx',
      'lib/**/*.ts',
      'scripts/**/*.ts',
    ],
    languageOptions: {
      parserOptions: {
        project: [
          './artifacts/api-server/tsconfig.json',
          './artifacts/mobile/tsconfig.json',
          './artifacts/partner-change-reporting/tsconfig.json',
          './lib/design-tokens/tsconfig.json',
          './scripts/tsconfig.json',
        ],
      },
    },
  },
];
