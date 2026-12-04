'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { lintDirectory } = require('../src/linter');

const rootDir = path.resolve(__dirname, '..');
const cliPath = path.join(rootDir, 'src', 'index.js');
const goodDir = path.join(rootDir, 'examples', 'good');
const badDir = path.join(rootDir, 'examples', 'bad');

function runTests() {
  // 1. 良い例の検証（エラー0、警告0、終了コード0）
  const goodResult = lintDirectory(goodDir);
  assert.equal(goodResult.summary.errors, 0, 'examples/good はエラー0件であるべき');
  assert.equal(goodResult.summary.warnings, 0, 'examples/good は警告0件であるべき');

  const goodCli = spawnSync(process.execPath, [cliPath, goodDir], { encoding: 'utf8' });
  assert.equal(goodCli.status, 0, 'examples/good の CLI 終了コードは 0 であるべき');

  // 2. 悪い例の検証（全ルールが発火し、終了コード1）
  const badResult = lintDirectory(badDir);
  const ruleIds = new Set(badResult.issues.map((i) => i.ruleId));

  assert.ok(ruleIds.has('claude-md/max-lines'), 'CLAUDE.md の行数超過が検知されるべき');
  assert.ok(ruleIds.has('context/japanese-token-budget'), '日本語トークン超過が検知されるべき');
  assert.ok(ruleIds.has('skill/frontmatter-required'), 'SKILL.md の必須フロントマター欠落が検知されるべき');
  assert.ok(ruleIds.has('mcp/deprecated-sse'), 'SSE トランスポート警告が検知されるべき');
  assert.ok(ruleIds.has('mcp/reserved-server-name'), 'workspace 予約名エラーが検知されるべき');
  assert.ok(ruleIds.has('config/hardcoded-secret'), 'シークレット直書き警告が検知されるべき');
  assert.ok(ruleIds.has('config/invalid-json'), '壊れた JSON エラーが検知されるべき');

  const badCli = spawnSync(process.execPath, [cliPath, badDir, '--format', 'json'], {
    encoding: 'utf8',
  });
  assert.equal(badCli.status, 1, 'examples/bad の CLI 終了コードは 1 であるべき');

  const parsedJson = JSON.parse(badCli.stdout);
  assert.ok(parsedJson.summary.errors >= 3, 'JSON出力に3件以上のエラーが含まれるべき');
  assert.ok(parsedJson.summary.warnings >= 4, 'JSON出力に4件以上の警告が含まれるべき');

  process.stdout.write('All tests passed successfully!\n');
}

runTests();
