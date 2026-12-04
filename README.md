# claude-config-lint

Zero-dependency static linter for Claude Code configuration files (`CLAUDE.md`, `.claude/skills/*/SKILL.md`, `.mcp.json`, and `.claude/settings.json`).

Catch bloated context files, deprecated MCP transports, invalid skill frontmatter, and hardcoded API secrets before they degrade agent performance or leak into Git.

## Installation & Usage

Run directly via `npx` without installing dependencies:

```bash
npx claude-config-lint .
```

Or run locally from source:

```bash
node src/index.js <target-directory>
```

### Options

- `--format text` (default): Human-readable report grouped by file.
- `--format json`: Machine-readable JSON output for CI pipelines.
- `-h, --help`: Show usage instructions.

### Exit Codes

- `0`: No errors found (warnings may still be present).
- `1`: One or more errors found, or invalid CLI arguments.

## Lint Rules (v0.1)

| Rule ID | Target | Severity | Description |
| --- | --- | --- | --- |
| `claude-md/max-lines` | CLAUDE.md | Warning | Warns if CLAUDE.md exceeds 200 lines to prevent context bloat. |
| `skill/frontmatter-required` | SKILL.md | Error | Errors if YAML frontmatter is missing name or description. |
| `skill/description-length` | SKILL.md | Warning | Warns if description exceeds 1024 characters. |
| `mcp/deprecated-sse` | .mcp.json | Warning | Warns on `"type": "sse"` and suggests migrating to Streamable HTTP (`"type": "http"`). |
| `mcp/reserved-server-name` | .mcp.json | Error | Errors if `workspace` is used as an MCP server name. |
| `config/hardcoded-secret` | .mcp.json, settings.json | Warning | Warns when API key-like strings (e.g., `sk-...`, `ghp_...`, `AKIA...`) are hardcoded instead of env references. |
| `config/invalid-json` | .mcp.json, settings.json | Error | Errors when JSON syntax is malformed. |
| `context/japanese-token-budget` | CLAUDE.md, SKILL.md | Warning | Estimates token count with Japanese character weighting (~1.5 tokens/char for CJK) and warns when exceeding budget (3,000 tokens for CLAUDE.md, 2,000 tokens for SKILL.md). |

## License

MIT © Hirofumi Nakano

---

## 日本語ドキュメント

claude-config-lint は、Claude Code の設定ファイル群（CLAUDE.md、.claude/skills/*/SKILL.md、.mcp.json、.claude/settings.json）を静的検査する、外部依存ゼロの Node.js 製 CLI リンターです。

### インストールと使い方

```bash
# npx で直接実行
npx claude-config-lint .

# ローカルファイルから実行
node src/index.js <対象ディレクトリ>

# JSON 形式で出力（CI 連携向け）
node src/index.js . --format json
```

### 終了コード

- `0`: エラーなし（警告のみの場合も 0）
- `1`: 1件以上のエラーを検出、または引数不正

### 検査ルール一覧（v0.1）

- **CLAUDE.md の肥大化検知** (`claude-md/max-lines`): 200行を超えた場合に警告を出します。
- **SKILL.md フロントマター検証** (`skill/frontmatter-required` / `skill/description-length`): name または description の欠落でエラー、description が1024文字を超えると警告を出します。
- **旧式 SSE トランスポート検知** (`mcp/deprecated-sse`): .mcp.json に `"type": "sse"` が含まれる場合、Streamable HTTP（`"type": "http"`）への移行を提案します。
- **予約サーバー名チェック** (`mcp/reserved-server-name`): .mcp.json のサーバー名に `workspace` が使われていた場合にエラーを出します。
- **シークレット直書き検知** (`config/hardcoded-secret`): .mcp.json や settings.json に `sk-` 等で始まるAPIキーらしい文字列が直書きされている場合に警告を出します。
- **JSON 構文エラー検知** (`config/invalid-json`): .mcp.json や settings.json が不正な JSON の場合にエラーを出します。
- **日本語トークン消費量の概算チェック** (`context/japanese-token-budget`): 日本語文字（全角・かな・漢字等）を約1.5トークン/文字として概算し、CLAUDE.md（目安3,000トークン）や SKILL.md（目安2,000トークン）が過大な場合に警告を出します。
