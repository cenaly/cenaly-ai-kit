# Cenaly AI Kit (`cenaly/cenaly-ai-kit`)

**Bring Your Own AI to Cenaly.** Connect **Claude Code**, **Claude Desktop / Claude.ai**, **OpenAI Codex CLI / ChatGPT**, **Google Antigravity**, **Cursor**, or **VS Code** directly to your Cenaly business account over **MCP (Model Context Protocol, spec `2025-06-18`) + OAuth 2.1**.

No extra AI markup, no middleman bot, and no copied API keys: use your own AI subscription to work with **Cenaly Books v2 accounting**, **bank statements**, **journal postings**, **tax worksheets**, **month-end close**, **management projects & budgets**, **team tasks & work chat**, **CRM counterparties & B2B documents**, **PDF refund letters**, **storefront & Website Builder**, **embeddable widgets**, **knowledge base**, and **daily operations** across all **17 business verticals**.

---

## Try in 30 Seconds (Zero-Signup Sandbox)

Want to test Cenaly with your AI client right now, before connecting a live business? Point your MCP client at the public sandbox (no sign-in, no token, no registration):

```text
https://api.cenaly.com/llm/mcp/sandbox
```

The sandbox serves a pre-populated demo business: accounting books with bank statement lines and postings, management projects, team tasks with checklists, mailboxes, CRM counterparties and B2B documents, a knowledge base, storefront settings and widgets.
- `tools/list` shows the tools the sandbox simulates on demo data (see the `sandbox` field of every tool in [`schemas/tools-manifest.json`](schemas/tools-manifest.json)); the same **6 MCP Resources** and **10 MCP Prompts** as on a live account are available, plus `cenaly://sandbox/about`.
- **Writes are real but private to your session**: adding a task, deciding a bank line (`books_bank_v2_preview` → `books_bank_v2_decide`), toggling a stop-list or "sending" an email changes only your own copy of the demo data. Mail is never delivered, nothing leaves the sandbox, and the data resets every hour and whenever you reconnect.
- Any other real write tool answers with a `dryRun: true` preview ("nothing changed"); a read tool without demo data answers `not_in_sandbox`.

---

## 60-Second Quick Start (Live Business Account via OAuth 2.1)

Choose your regional endpoint:
- **International (AWS contour)**: `https://api.cenaly.com/llm/mcp/account`
- **Russia (Yandex Cloud contour)**: `https://api.cenaly.ru/llm/mcp/account` (includes direct Russian bank statement sync via `bank_refresh`)

No API keys to copy: your client registers itself and opens the Cenaly OAuth 2.1 consent screen in the browser, where you pick:
1. **Read-only (`scope="account:read"`, recommended for a safe start)** — lists only `R0` read/preview tools and blocks every write at the server dispatcher (`403 scope_read_only`).
2. **Read & write (`scope="account"`)** — enables the operations your Cenaly role allows (owner or staff permissions); high-impact financial and closing actions go through two-step `confirmToken` previews.

You can revoke a connection at any time in the Cenaly admin app (**AI models → Connect your AI**).

### 1. Claude Code

Install this repository as a Claude Code plugin — it adds the 7 skills and the Cenaly MCP server in one step:

```text
/plugin marketplace add cenaly/cenaly-ai-kit
/plugin install cenaly@cenaly-ai-kit
```

Then run `/mcp`, pick `cenaly` and sign in. Prefer manual setup?

```bash
# Connect the live Cenaly account MCP server (OAuth 2.1 opens in your browser)
claude mcp add --transport http cenaly https://api.cenaly.com/llm/mcp/account

# Optional: the zero-signup sandbox
claude mcp add --transport http cenaly-sandbox https://api.cenaly.com/llm/mcp/sandbox

# Install the skills into your personal Claude Code skills directory
git clone https://github.com/cenaly/cenaly-ai-kit.git /tmp/cenaly-ai-kit
mkdir -p ~/.claude/skills
cp -R /tmp/cenaly-ai-kit/skills/cenaly-* ~/.claude/skills/
```

Or copy [`clients/claude-code/.mcp.json`](clients/claude-code/.mcp.json) into your project root.

### 2. OpenAI Codex CLI

```bash
codex mcp add cenaly --url https://api.cenaly.com/llm/mcp/account
codex mcp login cenaly

git clone https://github.com/cenaly/cenaly-ai-kit.git /tmp/cenaly-ai-kit
mkdir -p ~/.codex/skills
cp -R /tmp/cenaly-ai-kit/skills/cenaly-* ~/.codex/skills/
```

The same as a config file: [`clients/codex/config.toml`](clients/codex/config.toml) (merge it into `~/.codex/config.toml`).

### 3. Google Antigravity (CLI & IDE)

Add the servers to Antigravity's `mcp_config.json` (see [`clients/antigravity/mcp_config.json`](clients/antigravity/mcp_config.json)) and install the skills into your workspace:

```json
{
  "mcpServers": {
    "cenaly": { "serverUrl": "https://api.cenaly.com/llm/mcp/account" },
    "cenaly-sandbox": { "serverUrl": "https://api.cenaly.com/llm/mcp/sandbox" }
  }
}
```

```bash
git clone https://github.com/cenaly/cenaly-ai-kit.git /tmp/cenaly-ai-kit
mkdir -p .agents/skills
cp -R /tmp/cenaly-ai-kit/skills/cenaly-* .agents/skills/
```

### 4. Claude Desktop & Claude.ai (Web)

1. Open **Settings → Connectors → Add custom connector**.
2. Enter the remote MCP server URL: `https://api.cenaly.com/llm/mcp/account` (or `https://api.cenaly.ru/llm/mcp/account`).
3. Approve access on the Cenaly OAuth screen (choose **Read-only** or **Read & write**).
4. Details and skill upload: [`clients/claude-desktop/README.md`](clients/claude-desktop/README.md).

### 5. Cursor & VS Code

- **Cursor**: copy [`clients/cursor/mcp.json`](clients/cursor/mcp.json) to `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global).
- **VS Code**: copy [`clients/vscode/mcp.json`](clients/vscode/mcp.json) to `.vscode/mcp.json`.

### Optional Second Server: Own Telephony & Call Center (`/pbx-api/mcp`)

If your locations use Cenaly PBX / SIP telephony, call `list_mcp_endpoints` (or read `cenaly://account/vertical-profile`) to check if `/pbx-api/mcp` is active on your locations, and connect `https://api.cenaly.com/pbx-api/mcp` as a second MCP server for call logs, recordings, and PBX routing.

---

## Always Start With `cenaly://account/vertical-profile`

Cenaly supports **17 business verticals**:
- **Food service (5)**: `"restaurant"`, `"cafe"`, `"bar"`, `"fastfood"`, `"canteen"`
- **Commerce & hospitality (4)**: `"retail"`, `"ecommerce"`, `"hotel"`, `"pickup_point"`
- **Services (3)**: `"beauty"`, `"booking_services"` (with presets `"clinic"` and `"auto_service"`), `"professional_services"`
- **Education (1)**: `"education"`
- **Content & web (4)**: `"blog"`, `"corporate_site"`, `"widgets"`, `"chat"`

> **Golden Rule for AI Agents:** Never assume the user runs a restaurant. On the first turn of a session, read `cenaly://account/vertical-profile` (or call `list_locations` and `get_site_settings`) to learn the account's actual locations, `businessType`, terminology slots (`terms.item`, `terms.catalog`, `terms.guest`, `terms.provider`, `terms.visit`), currencies, accessible legal entities (`entityId`), cloud contour (`"aws"` vs `"yc"`), and session scope (`"account"` vs `"account:read"`).

---

## Portable Skills (`skills/*/SKILL.md`)

All 7 skills use the universal `SKILL.md` format supported by **Claude Code**, **OpenAI Codex CLI**, and **Google Antigravity**:

| Skill Directory | Domains Covered | When to Activate & Core Entry Tools |
|---|---|---|
| [`skills/cenaly-accounting-books/SKILL.md`](skills/cenaly-accounting-books/SKILL.md) | `"accounting"` (44 tools) | Double-entry accounting in Cenaly Books v2 (`"mgmt"`, `"statutory"`, `"tax"`, `"ifrs"`), chart of accounts, ledger postings, book bank reconciliation, expense journal, cash orders, manual adjustments, tax worksheets, and month-end close. Start with `books_entities` → `books_list`, `books_readiness`, `books_actions`, `books_chart`, `books_bank_lines`, `books_close_status`. |
| [`skills/cenaly-mgmt-projects/SKILL.md`](skills/cenaly-mgmt-projects/SKILL.md) | `"management"` (7 tools) | Management accounting P&L, cash flow, cost centers (ЦФО), project profitability, budgets, plan-vs-actual variance analysis, and book-to-book bridge (`"mgmt"` ↔ `"statutory"` ↔ `"ifrs"`). Start with `books_entities` → `books_mgmt_structure`, `books_mgmt_projects_list`, `books_mgmt_report`, `books_budgets_list`, `books_budget_planfact`, `books_bridge_get`. |
| [`skills/cenaly-tasks-team/SKILL.md`](skills/cenaly-tasks-team/SKILL.md) | `"tasks"` (18 tools) + `"crm"` deals/activities (6 tools) | Location task boards, subtasks, rich HTML checklists, recurring shift routines, in-task approvals, email linking, internal team chat, and CRM sales pipeline deals/activities. Start with `list_locations` → `team_members`, `team_tasks_list`, `team_templates_list`, `workchat_channels_list`, `crm_deals_list`, `crm_activities_list`. |
| [`skills/cenaly-crm-docs-refunds/SKILL.md`](skills/cenaly-crm-docs-refunds/SKILL.md) | `"bank"` (8 tools) + `"crm"` (20 of 26 tools — counterparties, contracts, B2B documents, settlements, refunds) + `"documents"` (17 tools) + `"mail"` (8 tools) | Counterparties → Bank statement linking (`bank_*` vs `books_bank_*`), counterparty cards, contracts, B2B invoices/acts/quotes (`crm_doc_*`), debt aging & reconciliation acts, customer refund letters (`refund_parse` → `refund_apply`), file storage, document templates, rich text/spreadsheets, and mailboxes. Start with `bank_list_accounts`, `crm_counterparty_get`, `crm_doc_registry`, `files_list`, `doc_templates_list`, `mail_list_mailboxes`. |
| [`skills/cenaly-site-widgets-kb/SKILL.md`](skills/cenaly-site-widgets-kb/SKILL.md) | `"site"` (26 tools) + `"kb"` (12 tools) | Storefront configuration, design templates, subdomain rename, Static Website Builder (AWS), embeddable widgets ("My Site"), automated trigger campaigns, blog drafts, guest reviews, and AI Knowledge Base collections/notes. Start with `get_site_settings`, `website_list`, `widgets_status_list`, `triggers_list`, `blog_posts_list`, `reviews_list`, `kb_list_collections`, `kb_search`. |
| [`skills/cenaly-ops-sales-stock/SKILL.md`](skills/cenaly-ops-sales-stock/SKILL.md) | `"ops"` (21 tools) + `"account"` (2 tools) + `"data"` (6 tools) | Daily revenue & POS risk alerts, phone-in-money dashboard, catalog items & stop-list ("86"), live/historical orders, warehouse stock & documents, customer lookup, table/room reservations, service appointments, staff timesheets, and hotel/school/pickup summaries. Start with `analytics_revenue_summary`, `analytics_risk_alerts`, `dashboards_summary`, `catalog_categories_list`, `orders_list`, `inventory_stock_list`, `vertical_summary`. |
| [`skills/cenaly-integrator/SKILL.md`](skills/cenaly-integrator/SKILL.md) | Cross-domain onboarding playbook | 2-hour end-to-end launch playbook for integrators and agencies setting up a new client location: vertical discovery, storefront appearance, catalog structure, external widgets, starter knowledge base, recurring shift checklists, and accounting entity readiness. |

---

## Built-In MCP Resources & Prompts (Zero-Config In-Protocol Context)

Even before installing local skills, the Cenaly MCP server exposes **6 MCP Resources** (`resources/list`, `resources/read`) and **10 MCP Prompts** (`prompts/list`, `prompts/get`):

### 6 MCP Resources
1. `cenaly://account/vertical-profile` (`application/json`, dynamic) — live profile of the authenticated account: locations, business verticals, terminology slots, currencies, legal entities, cloud contour, OAuth scope, AI-consent status, and `/pbx-api/mcp` availability.
2. `cenaly://guide/overview` (`text/markdown`) — domain map, ID dictionary (`locationId` vs `"domain"` vs `entityId` vs `"book"`), risk classes, and confirmation rules.
3. `cenaly://guide/accounting-books` (`text/markdown`) — Cenaly Books v2 architecture, chart of accounts, book bank reconciliation, adjustments vs cash orders vs expense journal, tax worksheets, and month-end close.
4. `cenaly://guide/crm-vs-books` (`text/markdown`) — Counterparties → Bank (`bank_list_accounts`, `bank_link_operations`) vs Accounting → Book Bank (`books_bank_lines`, `books_bank_decide`, `books_bank_v2_decide`), B2B commercial documents, and PDF refund requests.
5. `cenaly://guide/tasks-projects` (`text/markdown`) — team task board, rich checklists, auto-translation, internal team chat, management accounting projects, and CRM sales deals.
6. `cenaly://guide/site-widgets-kb` (`text/markdown`) — location storefront vs Static Website Builder vs external widgets vs triggers vs knowledge base.

### 10 MCP Prompts
- `prompt="morning_brief"` — Owner's morning brief (risks, revenue, overdue tasks, unread mail, unmatched bank lines).
- `prompt="reconcile_bank_month"` — Step-by-step bank statement reconciliation (`contour="books"` or `contour="crm"`).
- `prompt="month_close_check"` — Month-end close readiness audit (`books_readiness`, `books_completeness`, `books_exceptions_list`, `books_close_status`).
- `prompt="project_pnl_review"` — Management P&L by project/cost center and budget plan-vs-actual (`books_mgmt_report`, `books_budget_planfact`).
- `prompt="process_refund_letter"` — Parse and verify a customer refund letter (`refund_parse` → `refund_apply`).
- `prompt="prepare_b2b_documents"` — Prepare a B2B invoice, act, quote, or reconciliation act (`crm_doc_save_draft` → `crm_doc_issue_preview` → `crm_doc_issue`).
- `prompt="team_tasks_standup"` — Team stand-up summary, checklist execution report, and task assignment.
- `prompt="audit_storefront_and_widgets"` — Full audit of storefront settings, widgets, triggers, reviews, and KB gaps.
- `prompt="inventory_and_sales_check"` — Stock levels, below-minimum alerts, warehouse docs, and book inventory check.
- `prompt="onboard_new_location"` — Integrator 2-hour launch playbook for a new business location.

---

## Security, Risk Classes (`R0` / `R1` / `R2`), and Confirmations

Every MCP tool carries deterministic MCP `2025-06-18` annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) and risk metadata in [`schemas/tools-manifest.json`](schemas/tools-manifest.json):

| Risk Class | Count | MCP Annotations | Confirmation Policy & Agent Rules |
|---|---|---|---|
| **`R0` (Read-Only)** | 135 | `readOnlyHint: true`, `destructiveHint: false` | Safe queries, searches, reports, and dry-run previews (`*_list`, `*_get`, `*_search`, `*_preview`). Available in both `scope="account"` and `scope="account:read"` (and on `/llm/mcp/sandbox`). |
| **`R1` (Reversible Write / Draft)** | 45 | `readOnlyHint: false`, `destructiveHint: false` | Creates or updates drafts, tasks, checklist marks, internal chat messages, or stop-lists (`crm_doc_save_draft`, `books_adjustment_save`, `team_task_add`, `blog_posts_save_draft`, `triggers_save_draft`). Note: `kb_ask` and `refund_parse` are `R1` (`riskWhy="billing"`) because they consume the account's AI balance and are blocked in `account:read`. |
| **`R2` (Financial / Outbound / Destructive)** | 22 | `readOnlyHint: false`, `destructiveHint: true` (or `openWorldHint: true`) | Posts money/accounting entries, closes periods, sends external emails, activates visitor triggers, renames domains, or deletes files. **Always show the user the full preview and get explicit confirmation before calling any `R2` tool.** |

### Cryptographic Two-Step `confirmToken` (`mct1.*` and `rfc1.*`)
- **Mandatory `confirmToken` (`confirmMode="token_required"`)**:
  - `refund_apply` — requires `confirmToken` (`rfc1.*`, TTL 6h) from `refund_parse`.
  - `books_close_action` (when `action` is `"hardClose"`, `"lock"`, `"reopen"`, or `override: true`) — requires `confirmToken` (`mct1.*`, TTL 15m) from `books_close_action` with `dryRun: true`.
  - `books_mgmt_project_save` (when `op="delete"`) — requires `confirmToken` (`mct1.*`, TTL 1h) from `books_mgmt_project_save` with `op: "delete", dryRun: true`.
- **Paired Preview + Token (`confirmMode="token_optional"`)**:
  - `books_bank_v2_decide` (paired with `books_bank_v2_preview`, TTL 15m) and `crm_doc_issue` (paired with `crm_doc_issue_preview`, TTL 15m). Always run the preview tool first, show the user the summary, and pass the returned `confirmToken`.
- **Anti-Tampering & Anti-Replay**: Each `mct1.*` token is HMAC-SHA256 signed and bound to the brand, account, user `"sub"`, tool name, canonical arguments hash (`409 confirm_args_mismatch` if any parameter changes), live server state hash (`409 confirm_state_changed`), and a single-use nonce (`409 confirm_token_replayed`).

---

## Machine-Readable Schemas (`schemas/`)

Generated from the production Cenaly MCP registry — the same code that answers `tools/list` — never written by hand:

- [`schemas/tools-manifest.json`](schemas/tools-manifest.json) — every account tool with its input JSON Schema, domain, risk class (`R0`/`R1`/`R2`) and reason, confirmation mode, rights, verticals, clouds, MCP annotations and sandbox behaviour; plus the 6 Resources and 10 Prompts.
- [`schemas/domain-model.md`](schemas/domain-model.md) — how locations, legal entities, books, counterparties, documents and tasks connect; identifiers; risk and confirmation tables; terminology of all 17 verticals.
- [`schemas/error-codes.md`](schemas/error-codes.md) — dispatcher, confirmation and service error codes with the recovery action for an agent.

---

## Golden Evals (`evals/scenarios.yaml`)

11 golden scenarios (EN + RU prompts) for acceptance runs in Claude Code, Codex and Antigravity: one zero-signup sandbox tour and ten live-account scenarios (two of them in a read-only `account:read` session). Each scenario lists the expected resources and tools, which of them must stay read-only and which need the user's confirmation, plus assertions for the grader.

---

## Repository Structure

```text
cenaly-ai-kit/
├── README.md                              # Setup guide, sandbox, security model & skill map
├── LICENSE                                # MIT License
├── .mcp.json                              # MCP server shipped with the Claude Code plugin
├── .claude-plugin/
│   ├── plugin.json                        # Claude Code plugin manifest (plugin "cenaly")
│   └── marketplace.json                   # Single-plugin marketplace "cenaly-ai-kit"
├── clients/                               # Ready-to-copy client configurations
│   ├── claude-code/.mcp.json
│   ├── codex/config.toml
│   ├── antigravity/mcp_config.json
│   ├── claude-desktop/README.md
│   ├── cursor/mcp.json
│   └── vscode/mcp.json
├── skills/                                # 7 portable SKILL.md guides (Claude Code + Codex + Antigravity)
│   ├── cenaly-accounting-books/SKILL.md
│   ├── cenaly-mgmt-projects/SKILL.md
│   ├── cenaly-tasks-team/SKILL.md
│   ├── cenaly-crm-docs-refunds/SKILL.md
│   ├── cenaly-site-widgets-kb/SKILL.md
│   ├── cenaly-ops-sales-stock/SKILL.md
│   └── cenaly-integrator/SKILL.md
├── schemas/                               # Generated from the production MCP registry (zero drift)
│   ├── tools-manifest.json
│   ├── domain-model.md
│   └── error-codes.md
├── evals/
│   └── scenarios.yaml                     # 11 golden scenarios (sandbox + live account)
└── scripts/
    ├── validate.test.mjs                  # Checks skills, evals, README and configs against the manifest
    ├── generate-schemas.mjs               # Schema generator + --check drift guard (runs in the Cenaly monorepo)
    ├── lib/export-catalog.ts              # Registry export used by the generator
    └── publish-mirror.sh                  # Publishes this directory to github.com/cenaly/cenaly-ai-kit
```

Check the kit locally (Node.js 20+, no dependencies):

```bash
node --test scripts/validate.test.mjs
```

`validate.test.mjs` fails if a skill, eval, README or client config names a tool, prompt, resource or error code that the server does not have, if a read-only scenario uses a write tool, if a sandbox scenario uses a tool the sandbox does not simulate, or if a server tool is not covered by any skill.

---

## License

Released under the [MIT License](LICENSE).
