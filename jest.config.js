/* eslint-disable no-undef */
/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  moduleNameMapper: {
    '^@suika/common$': '<rootDir>/packages/common/src',
    '^@suika/geo$': '<rootDir>/packages/geo/src',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          paths: {
            '@suika/common': ['./packages/common/src'],
            '@suika/geo': ['./packages/geo/src'],
          },
        },
      },
    ],
  },
};
