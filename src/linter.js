'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_CLAUDE_MD_LINES = 200;
const MAX_SKILL_DESCRIPTION_CHARS = 1024;
const MAX_CLAUDE_MD_TOKENS = 3000;
const MAX_SKILL_MD_TOKENS = 2000;

const SECRET_PATTERNS = [
  { name: 'OpenAI / Anthropic系APIキー (sk-)', regex: /\bsk-[A-Za-z0-9_-]{16,}\b/ },
  { name: 'GitHub Personal Access Token (ghp_/github_pat_)', regex: /\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { name: 'AWS Access Key ID (AKIA)', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Slack Token (xoxb-/xoxp-)', regex: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/ },
  { name: 'Google API Key (AIza)', regex: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
];

/**
 * 日本語を含むテキストの概算トークン数を算出する。
 * 日本語（ひらがな・カタカナ・漢字・全角記号等）は1文字あたり約1.5トークン、
 * 英数字・ASCIIは4文字あたり約1トークンとして計算する。
 */
function estimateTokens(text) {
  let japaneseChars = 0;
  let asciiChars = 0;

  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (
      (code >= 0x3000 && code <= 0x30ff) || // 句読点・ひらがな・カタカナ
      (code >= 0x4e00 && code <= 0x9fff) || // CJK統合漢字
      (code >= 0xff00 && code <= 0xffef)    // 全角英数・半角カナ
    ) {
      japaneseChars += 1;
    } else {
      asciiChars += 1;
    }
  }

  return {
    japaneseChars,
    asciiChars,
    estimatedTokens: Math.ceil(japaneseChars * 1.5 + asciiChars * 0.25),
  };
}

/**
 * SKILL.md 先頭の YAML フロントマター（--- ... ---）を簡易パースする
 */
function parseFrontmatter(content) {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return null;
  }
  const endIndex = normalized.indexOf('\n---', 4);
  if (endIndex === -1) {
    return null;
  }

  const rawBlock = normalized.slice(4, endIndex);
  const lines = rawBlock.split('\n');
  const data = {};
  let currentKey = null;
  let multilineMode = null;

  for (const line of lines) {
    if (multilineMode && (line.startsWith('  ') || line.startsWith('\t') || line.trim() === '')) {
      const trimmed = line.replace(/^[ \t]{1,2}/, '');
      data[currentKey] = data[currentKey]
        ? `${data[currentKey]}${multilineMode === '|' ? '\n' : ' '}${trimmed}`
        : trimmed;
      continue;
    }

    multilineMode = null;
    const match = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!match) {
      continue;
    }

    const key = match[1];
    let val = match[2].trim();
    currentKey = key;

    if (val === '|' || val === '>') {
      multilineMode = val;
      data[key] = '';
    } else {
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      data[key] = val;
    }
  }

  return data;
}

function collectSkillFiles(baseDir) {
  const skillsRoot = path.join(baseDir, '.claude', 'skills');
  if (!fs.existsSync(skillsRoot) || !fs.statSync(skillsRoot).isDirectory()) {
    return [];
  }

  const entries = fs.readdirSync(skillsRoot, { withFileTypes: true });
  const results = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const skillMdPath = path.join(skillsRoot, entry.name, 'SKILL.md');
    if (fs.existsSync(skillMdPath) && fs.statSync(skillMdPath).isFile()) {
      results.push(skillMdPath);
    }
  }

  return results.sort();
}

function lintClaudeMd(relPath, content, issues) {
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines[lines.length - 1] === '') {
    lines.pop();
  }

  if (lines.length > MAX_CLAUDE_MD_LINES) {
    issues.push({
      file: relPath,
      ruleId: 'claude-md/max-lines',
      severity: 'warning',
      line: MAX_CLAUDE_MD_LINES + 1,
      message: `CLAUDE.md が ${lines.length} 行あります（推奨上限: ${MAX_CLAUDE_MD_LINES} 行）。肥大化を防ぐため、詳細ルールは .claude/skills/ やサブディレクトリの CLAUDE.md に分割してください。`,
    });
  }

  const tokenStats = estimateTokens(normalized);
  if (tokenStats.japaneseChars > 0 && tokenStats.estimatedTokens > MAX_CLAUDE_MD_TOKENS) {
    issues.push({
      file: relPath,
      ruleId: 'context/japanese-token-budget',
      severity: 'warning',
      message: `日本語文字 ${tokenStats.japaneseChars} 文字を含むため、概算トークン数が約 ${tokenStats.estimatedTokens} トークンと大きくなっています（目安上限: ${MAX_CLAUDE_MD_TOKENS} トークン）。簡潔な表現に圧縮してください。`,
    });
  }
}

function lintSkillMd(relPath, content, issues) {
  const frontmatter = parseFrontmatter(content);

  if (!frontmatter) {
    issues.push({
      file: relPath,
      ruleId: 'skill/frontmatter-required',
      severity: 'error',
      line: 1,
      message: 'SKILL.md の先頭に YAML フロントマター（---）がありません。name と description を定義してください。',
    });
  } else {
    const hasName = typeof frontmatter.name === 'string' && frontmatter.name.trim().length > 0;
    const hasDesc =
      typeof frontmatter.description === 'string' && frontmatter.description.trim().length > 0;

    if (!hasName || !hasDesc) {
      const missing = [];
      if (!hasName) missing.push('name');
      if (!hasDesc) missing.push('description');
      issues.push({
        file: relPath,
        ruleId: 'skill/frontmatter-required',
        severity: 'error',
        line: 1,
        message: `SKILL.md のフロントマターに必須フィールド（${missing.join(', ')}）がありません。`,
      });
    }

    if (hasDesc && frontmatter.description.trim().length > MAX_SKILL_DESCRIPTION_CHARS) {
      issues.push({
        file: relPath,
        ruleId: 'skill/description-length',
        severity: 'warning',
        line: 1,
        message: `description が ${frontmatter.description.trim().length} 文字あります（上限目安: ${MAX_SKILL_DESCRIPTION_CHARS} 文字）。スキル選択時のコンテキスト圧迫を防ぐため要約してください。`,
      });
    }
  }

  const tokenStats = estimateTokens(content);
  if (tokenStats.japaneseChars > 0 && tokenStats.estimatedTokens > MAX_SKILL_MD_TOKENS) {
    issues.push({
      file: relPath,
      ruleId: 'context/japanese-token-budget',
      severity: 'warning',
      message: `日本語文字 ${tokenStats.japaneseChars} 文字を含み、概算トークン数が約 ${tokenStats.estimatedTokens} トークンに達しています（目安上限: ${MAX_SKILL_MD_TOKENS} トークン）。手順の簡略化を検討してください。`,
    });
  }
}

function checkSecretsInObject(relPath, obj, keyPath, issues) {
  if (typeof obj === 'string') {
    // 環境変数展開プレースホルダは許容
    if (/^\$\{[A-Z0-9_]+\}$/.test(obj.trim())) {
      return;
    }
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.regex.test(obj)) {
        issues.push({
          file: relPath,
          ruleId: 'config/hardcoded-secret',
          severity: 'warning',
          message: `"${keyPath}" に ${pattern.name} とみられるシークレット文字列が直書きされています。"\${ENV_VAR}" 形式の環境変数参照に置き換えてください。`,
        });
        break;
      }
    }
    return;
  }

  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => {
      checkSecretsInObject(relPath, item, `${keyPath}[${idx}]`, issues);
    });
    return;
  }

  if (obj && typeof obj === 'object') {
    for (const [key, val] of Object.entries(obj)) {
      const nextPath = keyPath ? `${keyPath}.${key}` : key;
      checkSecretsInObject(relPath, val, nextPath, issues);
    }
  }
}

function lintMcpJson(relPath, rawContent, issues) {
  let parsed;
  try {
    parsed = JSON.parse(rawContent);
  } catch (err) {
    issues.push({
      file: relPath,
      ruleId: 'config/invalid-json',
      severity: 'error',
      message: `JSON の構文が壊れています: ${err.message}`,
    });
    return;
  }

  if (!parsed || typeof parsed !== 'object') {
    issues.push({
      file: relPath,
      ruleId: 'config/invalid-json',
      severity: 'error',
      message: '.mcp.json のルートは JSON オブジェクトである必要があります。',
    });
    return;
  }

  const servers = parsed.mcpServers && typeof parsed.mcpServers === 'object' ? parsed.mcpServers : parsed;

  for (const [serverName, serverConfig] of Object.entries(servers)) {
    if (serverName === 'workspace') {
      issues.push({
        file: relPath,
        ruleId: 'mcp/reserved-server-name',
        severity: 'error',
        message: 'MCPサーバー名に予約名 "workspace" は使用できません。別のサーバー名に変更してください。',
      });
    }

    if (serverConfig && typeof serverConfig === 'object') {
      const transportType = serverConfig.type || serverConfig.transport;
      if (transportType === 'sse') {
        issues.push({
          file: relPath,
          ruleId: 'mcp/deprecated-sse',
          severity: 'warning',
          message: `サーバー "${serverName}" で旧式の SSE トランスポート（"type": "sse"）が指定されています。現行仕様の Streamable HTTP（"type": "http"）への移行を推奨します。`,
        });
      }
    }
  }

  checkSecretsInObject(relPath, parsed, '', issues);
}

function lintSettingsJson(relPath, rawContent, issues) {
  let parsed;
  try {
    parsed = JSON.parse(rawContent);
  } catch (err) {
    issues.push({
      file: relPath,
      ruleId: 'config/invalid-json',
      severity: 'error',
      message: `JSON の構文が壊れています: ${err.message}`,
    });
    return;
  }

  if (!parsed || typeof parsed !== 'object') {
    issues.push({
      file: relPath,
      ruleId: 'config/invalid-json',
      severity: 'error',
      message: 'settings.json のルートは JSON オブジェクトである必要があります。',
    });
    return;
  }

  checkSecretsInObject(relPath, parsed, '', issues);
}

function lintDirectory(targetDir) {
  const issues = [];
  const checkedFiles = [];

  // 1. CLAUDE.md
  const claudeMdPath = path.join(targetDir, 'CLAUDE.md');
  if (fs.existsSync(claudeMdPath) && fs.statSync(claudeMdPath).isFile()) {
    const rel = 'CLAUDE.md';
    checkedFiles.push(rel);
    lintClaudeMd(rel, fs.readFileSync(claudeMdPath, 'utf8'), issues);
  }

  // 2. .claude/skills/*/SKILL.md
  const skillPaths = collectSkillFiles(targetDir);
  for (const fullSkillPath of skillPaths) {
    const rel = path.relative(targetDir, fullSkillPath).split(path.sep).join('/');
    checkedFiles.push(rel);
    lintSkillMd(rel, fs.readFileSync(fullSkillPath, 'utf8'), issues);
  }

  // 3. .mcp.json
  const mcpJsonPath = path.join(targetDir, '.mcp.json');
  if (fs.existsSync(mcpJsonPath) && fs.statSync(mcpJsonPath).isFile()) {
    const rel = '.mcp.json';
    checkedFiles.push(rel);
    lintMcpJson(rel, fs.readFileSync(mcpJsonPath, 'utf8'), issues);
  }

  // 4. .claude/settings.json
  const settingsJsonPath = path.join(targetDir, '.claude', 'settings.json');
  if (fs.existsSync(settingsJsonPath) && fs.statSync(settingsJsonPath).isFile()) {
    const rel = '.claude/settings.json';
    checkedFiles.push(rel);
    lintSettingsJson(rel, fs.readFileSync(settingsJsonPath, 'utf8'), issues);
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;

  return {
    targetDir,
    checkedFiles,
    issues,
    summary: {
      errors,
      warnings,
    },
  };
}

module.exports = {
  lintDirectory,
  estimateTokens,
  parseFrontmatter,
};
