---
name: cenaly-accounting-books
description: Work with Cenaly Books v2 double-entry accounting (44 tools in domain "accounting"): legal entities, books ("mgmt", "statutory", "tax", "ifrs"), chart of accounts, postings, book bank statement reconciliation, expense journal, cash orders, manual adjustments, sub-ledgers, tax worksheets, regulatory forms, and month-end close. Activate whenever the user asks about accounting, ledgers, trial balance (ОСВ), financial statements, book bank statements, taxes, or closing a period.
---

# Cenaly Books v2 & Double-Entry Accounting (`cenaly-accounting-books`)

Use this skill whenever the user wants to inspect or modify **Cenaly Books** (`domain="accounting"`, 44 tools) — legal entities, double-entry postings, trial balance (ОСВ), P&L, balance sheet, book bank statement lines, cash orders (ПКО/РКО), expense journal, manual adjustments, tax worksheets, regulatory forms, or month-end closing.

> **In-Protocol Companion Resource:** You can also read `cenaly://guide/accounting-books` and `cenaly://guide/crm-vs-books` via MCP `resources/read` at any time.

---

## 1. Critical Guardrails & Common Mistakes to Avoid

### A. Never Confuse `entityId` (Accounting Books) with `locationId` (Storefront / CRM)
- Accounting in Cenaly belongs to a **legal entity** (`entityId` from `books_entities`, e.g., an LLC or sole proprietorship), **not** a storefront point (`locationId` from `list_locations`).
- Each legal entity can maintain multiple books (`book="<bookId>"` from `books_entities` or `books_list`, such as `"mgmt"`, `"statutory"`, `"tax"`, `"ifrs"`). Omitting `"book"` targets the entity's primary book.

### B. Never Mix Up Accounting Book Bank (`books_bank_*`) and CRM Bank (`bank_*`)

| Dimension | Accounting → Book Bank (`books_bank_*`) | Counterparties → Bank (`bank_*`) |
|---|---|---|
| **Purpose** | Double-entry accounting classification (`class="<classId>"` + `attrs={...}`) and multi-book ledger postings (`books_postings`, `books_ledger_lines`) | Operational linking of payments to CRM counterparty cards (`counterpartyId`) and commercial invoices (`docId`) to update operational debt (`crm_ledger_get`, `crm_payables_ledger`) |
| **Scope Identifier** | `entityId` (from `books_entities`) + optional `book="<bookId>"` | `locationId` or `domain="CODE"` (from `list_locations`) + `accountKey` (from `bank_list_accounts`) |
| **Row Identifier** | `itemId` (starts with `"bank:"`, from `books_bank_lines`) + `month="YYYY-MM"` | `opId` + `month="YYYY-MM"` (from `bank_search_operations`) |
| **Tools** | `books_bank_lines`, `books_bank_v2_preview`, `books_bank_v2_decide`, `books_bank_decide` | `bank_list_accounts`, `bank_search_operations`, `bank_get_operation`, `bank_suggest_links`, `bank_link_operations`, `bank_upload_statement`, `bank_import_status`, `bank_refresh` |

### C. Drafts vs Posting (Two-Stage Accounting Safety)
- **Creating a draft never alters the general ledger:**
  - `books_adjustment_save` (`R1`) creates or updates an adjustment in `"draft"` status; nothing enters the ledger until `books_adjustment_action` (`R2`) is called with `action: "post"`.
  - `books_operations_import_preview` (`R0`) dry-runs a table of operations, and `books_operations_import_drafts` (`R1`) creates adjustment drafts without posting them.
  - `books_cash_order_create` with `dryRun: true` previews a cash order without writing; calling without `dryRun` and `post: false` saves a draft, while `post: true` (or `action: "post"`) posts to the cash book and ledger.
  - `books_form_draft` (`R1`) saves an immutable draft of a regulatory return; **filing tax returns with government authorities (RS.ge, FNS, etc.) is never exposed in MCP (`R3`)**.

### D. Confirmation Rules & Cryptographic `confirmToken` (`mct1.*`)
1. **Read-Only Sessions (`scope="account:read"`)**: Only `R0` tools are permitted. Any `R1` or `R2` call is rejected at the server dispatcher with `403 scope_read_only`.
2. **Mandatory Server `confirmToken` (`confirmMode="token_required"`)**:
   - `books_close_action` when `"action"` is `"hardClose"`, `"lock"`, `"reopen"`, or when `override: true`:
     1. First call `books_close_action` with `{ entityId, period, action, dryRun: true, ... }` (include `comment="..."` for `"reopen"` or `override: true`).
     2. Present the checklist state, blockers, and impact to the user and ask for explicit confirmation.
     3. Repeat `books_close_action` with the **exact same arguments** (without `dryRun`) plus the returned `confirmToken` (`mct1.*`, valid 15 minutes). Any change to arguments triggers `409 confirm_args_mismatch`; any change to book state triggers `409 confirm_state_changed`.
3. **Paired Preview + Token (`confirmMode="token_optional"`)**:
   - `books_bank_v2_preview` → `books_bank_v2_decide`: Always run `books_bank_v2_preview` first with `decision: { kind, facts, allocations, evidenceRefs }`, show the multi-book postings preview to the user, get confirmation, and pass the returned `decideArgs` and `confirmToken` (`mct1.*`, valid 15 minutes) to `books_bank_v2_decide`.
4. **Explicit User Confirmation (`confirmMode="hint"`, `destructiveHint: true`)**:
   - Before calling `books_bank_decide`, `books_adjustment_action`, `books_expense_journal_save`, `books_cash_order_create` (without `dryRun: true`), or soft actions of `books_close_action` (`"runJobs"`, `"softClose"`, `"approve"`), always display the exact parameters and financial impact and wait for the user's explicit "yes".
5. **AWS Async Queue Note**: On international AWS brands, write mutations (`books_bank_decide`, `books_bank_v2_decide`, `books_cash_order_create`, `books_exception_resolve`) may return `{ queued: true }`. Wait a few seconds before re-reading `books_bank_lines` or `books_ledger_lines`. On `cenaly.ru` (Yandex Cloud), mutations return synchronously.

---

## 2. Exact Call Chains by Workflow

### Workflow 1: Discovery, Readiness & Accountant To-Do List
1. `books_entities` with `{}` → lists legal entities (`entityId`, `"name"`, `"country"`, `"archived"`). *(If a staff user receives 403 on listing all entities, read `cenaly://account/vertical-profile` or ask the user for `entityId`.)*
2. `books_entities` with `{ entityId, period: "YYYY-MM" }` → returns caller rights (`"acct.read"`, `"acct.review"`, `"acct.post"`, `"acct.close"`, `"acct.close.override"`, `"acct.settings"`), country pack (`"ge"`, `"ru"`, `"tr"`, etc.), and `books[]`.
3. `books_list` with `{ entityId, period: "YYYY-MM" }` → inspects all books (`"mgmt"`, `"statutory"`, `"tax"`, `"ifrs"`), functional currency, chart ID, and read-model revision.
4. `books_readiness` with `{ entityId, period: "YYYY-MM" }` and `books_actions` with `{ entityId, period: "YYYY-MM" }` → checks engine version (`"v1"`/`"v2"`), source coverage, and prioritized accountant tasks (`"blocker"`, `"high"`, `"medium"`, `"low"`).
5. `books_chart` with `{ entityId, book?, period? }` and `books_policy_get` with `{ entityId, book?, include: ["document", "adjustment"] }` → loads postable leaf accounts, normal side (`"D"`/`"C"`), required analytic dimensions (`dims[]`), and adjustment approval rules.

### Workflow 2: Inspecting Trial Balance (ОСВ), Postings & Financial Statements
1. **Books v2 Ledger & Turnovers (`books_ledger_lines` / `books_postings`)**:
   - Trial balance turnovers: `{ entityId, book?, view: "turnover", year: "YYYY", from: "YYYY-MM", to: "YYYY-MM" }`.
   - Individual posting lines: `{ entityId, book?, view: "lines", year: "YYYY", from: "YYYY-MM", to: "YYYY-MM", account?, counterparty?, docId?, limit: 100 }`.
   - Paginate using `cursor: "<next>"`. If `409 stale` is returned, the read model was rebuilt — restart pagination without `"cursor"`.
2. **Drill Down to Source Document (`books_journal_events` → `books_journal_event`)**:
   - Search events: `books_journal_events` with `{ entityId, period: "YYYY-MM", readiness?, kind?, q? }`.
   - Inspect full debit/credit entries of one document: `books_journal_event` with `{ entityId, docId }`.
3. **Operational & Statutory Financial Statements (`books_reports` & `books_statements`)**:
   - `books_reports` with `{ entityId, report: "trial-balance" | "general-ledger" | "pnl", period: "YYYY-MM" | "YYYY-Qn" | "YYYY", account?, location?, costCenter?, counterparty? }`.
   - `books_statements` with `{ entityId, view: "statements" | "annual_package", year: "YYYY" }` (or `month: "YYYY-MM"`), plus `explain: "<lineAddress>"` to trace any balance sheet or P&L line down to accounts and postings.

### Workflow 3: Reconciling Book Bank Statement Lines (`books_bank_*`)
1. Call `books_bank_lines` with `{ entityId, period: "YYYY-MM", include: ["classes", "rules", "balances", "imports"] }` (optionally filter by `status: "unclassified"` or `"suggested"` or `"incomplete"`).
2. Check statement-vs-book balance discrepancies in `balances[]` and inspect unmatched rows (`itemId` starts with `"bank:"`).
3. **Path A — Books v2 Multi-Book Decision (`books_bank_v2_preview` → `books_bank_v2_decide`)**:
   - Call `books_bank_v2_preview` with `{ entityId, month: "YYYY-MM", itemId }` to inspect the line context and allowed decision catalog.
   - Call `books_bank_v2_preview` with `{ entityId, month: "YYYY-MM", itemId, decision: { kind, facts, allocations?, evidenceRefs? }, reason? }` to dry-run postings across all affected books and obtain `decideArgs` + `confirmToken` (`mct1.*`).
   - Show the postings preview to the user, get confirmation, and call `books_bank_v2_decide` with `{ ...decideArgs, confirmToken }`.
   - If `books_bank_v2_preview` returns `gate: "decision_v2_disabled"`, fall back to Path B (`books_bank_decide`).
4. **Path B — Standard Book Bank Classification (`books_bank_decide`)**:
   - Pick a valid `"class"` from `classes[].id` and populate all `classes[].required` keys in `"attrs"`.
   - Show the proposed classification table to the user and ask for confirmation.
   - Call `books_bank_decide` with `{ entityId, action: "classify", month: "YYYY-MM", itemId, class: "<classId>", attrs: { ... }, learn?: { counterparty: true, text: true, amount: false } }`.
   - For suggested document pairs (`status="suggested"`), use `action: "confirm_match"` or `"reject_match"` with `specId` and `matchId`.

### Workflow 4: Expense Journal, Cash Orders (ПКО/РКО) & Manual Adjustments
1. **Primary Business Expenses & Advance Reports (`books_expense_journal_list` → `books_expense_journal_save`)**:
   - Read records: `books_expense_journal_list` with `{ view: "journal", entityId, period: "YYYY-MM", docs?: "missing" }`, `{ view: "articles", locationId }`, or `{ view: "advance_report", entityId, from: "YYYY-MM-DD", to: "YYYY-MM-DD", employee? }`.
   - Add/edit/void after user confirmation: `books_expense_journal_save` with `{ action: "add", record: { locationId, date, category, amount, currency?, entityId?, article?, counterparty? } }` or `{ action: "update" | "remove", id, set?, baseVersion }`.
2. **Cash Desk Orders & Cash Book (`books_cash_orders_list` → `books_cash_order_create`)**:
   - Verify leaf accounts via `books_chart` first.
   - Read cash orders or cash book: `books_cash_orders_list` with `{ entityId, view: "orders" | "order" | "cash_book", period: "YYYY-MM", orderId?, account?, from?, to? }`. (Returns `409 cash_orders_unsupported` if the chart has no cash sub-accounts.)
   - Dry-run first: `books_cash_order_create` with `{ entityId, action: "create", dryRun: true, side: "in" | "out", date: "YYYY-MM-DD", cashAccount, corrAccount, amount: "500.00", partyName, basis }`.
   - Show preview and suggested `cashFlowItem` to the user, get confirmation, then call `books_cash_order_create` without `dryRun` (`post: false` for draft, `post: true` to post immediately).
3. **Manual Adjustments & Bulk Operations Import (`books_adjustments` → `books_adjustment_save` → `books_adjustment_action`)**:
   - Inspect existing adjustments: `books_adjustments` with `{ entityId, period: "YYYY-MM", status?, id? }`.
   - Create draft (`R1`): `books_adjustment_save` with `{ entityId, kind: "judgement" | "reclassification" | "estimate" | "error" | "opening" | "autoReversal", effectiveDate: "YYYY-MM-DD", currency, reason, lines: [{ account, dc: "D", amount: "100.00" }, { account, dc: "C", amount: "100.00" }] }` (debits must equal credits).
   - For bulk tables (XLSX/CSV or `rows[]`), run `books_operations_import_preview` (`R0`) first, then `books_operations_import_drafts` (`R1`).
   - Advance workflow (`R2`, requires user confirmation): `books_adjustment_action` with `{ entityId, id: "adj-...", action: "review" | "approve" | "post" | "void", version, voidReason? }`.
4. **Opening Balances (`books_opening_get` → `books_opening_import_preview`)**:
   - Inspect manual and imported opening balances via `books_opening_get` (`{ entityId, mode: "both", formats: true }`) and dry-run trial-balance (ОСВ) imports via `books_opening_import_preview` (`{ entityId, asOf: "YYYY-MM-DD", fileBase64 }`).

### Workflow 5: Sub-Ledgers, Reconciliations, Fixed Assets, Inventory, Money & Registers
- **Counterparty Sub-Ledgers**: `books_settlements` (`{ entityId, period: "YYYY-MM", side: "receivables" | "payables" }`) and `books_settlement_link` (`{ entityId, action: "check" | "link", period: "YYYY-MM" }`).
- **Acquiring, Delivery Platforms & Fiscal Z-Reports**: `books_reconciliations` (`{ entityId, kind: "acquiring" | "platforms" | "fiscal_days", period: "YYYY-MM" }`).
- **Money Matrix & 30-Day Payment Calendar**: `books_money_summary` (`{ entityId, from: "YYYY-MM-DD", to: "YYYY-MM-DD", source?, day? }`) and `books_payment_calendar` (`{ entityId, from: "YYYY-MM-DD", to: "YYYY-MM-DD" }`).
- **Fixed Assets & Book Inventory**: `books_assets_list` (`{ entityId, period: "YYYY-MM" }`) and `books_stock_recon` (`{ entityId, view: "check" | "balances" | "journal" | "moves", asOf?, from?, to? }`).
- **IFRS & Valuation Registers**: `books_registers_list` (`{ entityId, register: "leases" | "loans" | "valuation" | "calculations" | "subsequent_events", period?, valuationKind?, id? }`).

### Workflow 6: Tax Worksheets, Regulatory Forms & `404 capability_not_in_pack`
1. **National Tax Worksheets (`books_tax_worksheets`)**:
   - Call `books_tax_worksheets` with `{ entityId, kind: "vat" | "profit" | "profit_return" | "annual" | "small_business" | "usn" | "withholding" | "radar" | "taxpayer_check", period?, year?, usnView?, cell?, taxId? }`.
   - **Handling `404 capability_not_in_pack`**: Each country pack only activates tax mechanisms applicable to that jurisdiction and regime (for example, `"usn"` is specific to Russia's simplified tax regime; `"small_business"` or distributed profit tax applies only where supported). If `books_tax_worksheets` returns `404 capability_not_in_pack`, explain that the worksheet does not apply to this entity's country pack and do not retry.
2. **Regulatory Forms (`books_forms_list` → `books_form_get` → `books_form_draft`)**:
   - List forms: `books_forms_list` with `{ entityId, period: "YYYY-MM" | "YYYY-Qn" | "YYYY" }`.
   - Compute live values or explain a cell: `books_form_get` with `{ entityId, formId, period, view: "live", explain?: "<cellId>" }`.
   - Save an immutable draft instance (`R1`): `books_form_draft` with `{ entityId, formId, period, settings?: { ... } }`.

### Workflow 7: Month-End Close Audit & Execution (`books_close_status` → `books_close_action`)
1. Run the 4-step readiness audit:
   - `books_completeness` (`{ entityId, period: "YYYY-MM" }`) — source coverage across bank, POS/cash, expenses, payroll, warehouse.
   - `books_exceptions_list` (`{ entityId, period: "YYYY-MM", status: "active" }`) — open blockers and discrepancies.
   - `books_close_status` (`{ entityId, period: "YYYY-MM", full: true }`) — close state (`"open"`, `"softClosed"`, `"hardClosed"`, `"locked"`), readiness %, checklist items, period-end jobs, and `lastRun`.
   - `books_settlements`, `books_stock_recon` (`view: "check"`), and `books_reconciliations` — sub-ledger and inventory invariants.
2. Resolve or accept exceptions (after user confirmation): `books_exception_resolve` (`{ entityId, id, action: "resolve" | "accept" | "snooze" | "assign", comment? }` — `"comment"` is mandatory when accepting a blocker).
3. Execute close actions (`books_close_action`):
   - For `"runJobs"`, `"softClose"`, or `"approve"` (without `override: true`): confirm with the user, then call `books_close_action`.
   - For `"hardClose"`, `"lock"`, `"reopen"`, or `override: true`: **always** call `books_close_action` with `dryRun: true` first to mint the `mct1.*` `confirmToken`, show the preview to the user, and call `books_close_action` again with identical arguments plus `confirmToken`.
