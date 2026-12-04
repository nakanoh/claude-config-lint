#!/usr/bin/env node

'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { lintDirectory } = require('./linter');

function printHelp() {
  const helpText = `
claude-config-lint v0.1.0
Claude Code 設定ファイル・スキル・MCP設定の静的検証ツール

使い方:
  claude-config-lint <対象ディレクトリ> [オプション]
  node src/index.js <対象ディレクトリ> [オプション]

オプション:
  --format <text|json>  出力形式を指定 (デフォルト: text)
  -h, --help            ヘルプを表示
`;
  process.stdout.write(helpText.trim() + '\n');
}

function parseArgs(argv) {
  let targetDir = null;
  let format = 'text';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      return { help: true };
    }
    if (arg === '--format') {
      const next = argv[i + 1];
      if (!next || (next !== 'text' && next !== 'json')) {
        throw new Error('--format には "text" または "json" を指定してください。');
      }
      format = next;
      i += 1;
      continue;
    }
    if (arg.startsWith('--format=')) {
      const val = arg.slice('--format='.length);
      if (val !== 'text' && val !== 'json') {
        throw new Error('--format には "text" または "json" を指定してください。');
      }
      format = val;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error(`不明なオプションです: ${arg}`);
    }
    if (!targetDir) {
      targetDir = arg;
    } else {
      throw new Error(`余分な引数があります: ${arg}`);
    }
  }

  return {
    help: false,
    targetDir: targetDir || '.',
    format,
  };
}

function formatTextReport(result) {
  const lines = [];
  lines.push(`検査対象: ${result.targetDir}`);
  lines.push(`検査ファイル数: ${result.checkedFiles.length}`);
  lines.push('');

  if (result.checkedFiles.length === 0) {
    lines.push('対象となる Claude 設定ファイルは見つかりませんでした。');
    return lines.join('\n');
  }

  const grouped = new Map();
  for (const file of result.checkedFiles) {
    grouped.set(file, []);
  }
  for (const issue of result.issues) {
    if (!grouped.has(issue.file)) {
      grouped.set(issue.file, []);
    }
    grouped.get(issue.file).push(issue);
  }

  for (const [file, issues] of grouped.entries()) {
    if (issues.length === 0) {
      lines.push(`[OK] ${file}`);
      continue;
    }
    lines.push(`[NG] ${file}`);
    for (const issue of issues) {
      const tag = issue.severity === 'error' ? 'エラー' : '警告  ';
      const loc = issue.line ? ` (L${issue.line})` : '';
      lines.push(`  - [${tag}] (${issue.ruleId})${loc}: ${issue.message}`);
    }
  }

  lines.push('');
  lines.push(
    `結果: エラー ${result.summary.errors} 件 / 警告 ${result.summary.warnings} 件`
  );

  return lines.join('\n');
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`引数エラー: ${err.message}\n`);
    process.exit(1);
  }

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  const resolvedDir = path.resolve(process.cwd(), options.targetDir);
  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    process.stderr.write(`エラー: ディレクトリが見つかりません: ${resolvedDir}\n`);
    process.exit(1);
  }

  const result = lintDirectory(resolvedDir);

  if (options.format === 'json') {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    process.stdout.write(formatTextReport(result) + '\n');
  }

  process.exit(result.summary.errors > 0 ? 1 : 0);
}

main();
