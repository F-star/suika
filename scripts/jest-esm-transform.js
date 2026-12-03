/* eslint-disable no-undef */
const esbuild = require('esbuild');

module.exports = {
  process(sourceText, sourcePath) {
    const sanitized = sourceText.replace(/\bimport\.meta\.url\b/g, '""');
    const result = esbuild.transformSync(sanitized, {
      loader: 'js',
      format: 'cjs',
      target: 'es2020',
      sourcefile: sourcePath,
    });
    return { code: result.code };
  },
};
