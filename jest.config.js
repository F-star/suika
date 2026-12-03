/* eslint-disable no-undef */
/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  transform: {
    '^.+\\.tsx?$': 'ts-jest',
    '^.+\\.(jsx?|mjs)$': '<rootDir>/scripts/jest-esm-transform.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!.*(fractional-indexing|woff2-encoder))',
  ],
  moduleNameMapper: {
    '^@suika/pathkit/pathkit\\.wasm\\?url$':
      '<rootDir>/scripts/jest-empty-mock.js',
    '^@suika/common$': '<rootDir>/packages/common/src/index.ts',
    '^@suika/geo$': '<rootDir>/packages/geo/src/index.ts',
    '^@suika/render$': '<rootDir>/packages/render/src/index.ts',
    '^@suika/render-canvas$': '<rootDir>/packages/render-canvas/src/index.ts',
    '^@suika/render-svg$': '<rootDir>/packages/render-svg/src/index.ts',
    '^@suika/render-pixi$': '<rootDir>/packages/render-pixi/src/index.ts',
  },
};
