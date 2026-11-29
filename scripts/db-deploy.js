'use strict';
const { spawnSync } = require('node:child_process');

// マイグレーションにはTransaction Poolerではなく、直接接続またはSession Poolerを使う。
const databaseUrl = process.env.DIRECT_DATABASE_URL;
if (!databaseUrl) {
  throw new Error('Set DIRECT_DATABASE_URL to the migration database connection URL');
}

const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
  env: { ...process.env, DATABASE_URL: databaseUrl },
  stdio: 'inherit'
});
if (result.error) {
  throw result.error;
}
process.exitCode = result.status === null ? 1 : result.status;
