---
name: cenaly-mgmt-projects
description: Work with Cenaly management accounting (domain "management", 7 tools): P&L and cash-flow articles, cost centers (ЦФО), management projects, project P&L, budgets, plan-vs-actual variance analysis, breakeven, and book-to-book bridge ("mgmt" ↔ "statutory" ↔ "ifrs"). Activate whenever the user asks about management P&L, cash flow (ДДС), cost centers, project profitability, budgets, plan vs actual, or differences between management and statutory books.
---

# Management Accounting, Projects, Budgets & Book Bridge (`cenaly-mgmt-projects`)

Use this skill whenever the user wants to analyze or configure **management accounting** (`domain="management"`, 7 tools) in Cenaly Books — P&L and cash-flow articles, cost centers (ЦФО), management projects, project profitability, budgets, plan-vs-actual variances, or the reconciliation bridge between management, statutory, and IFRS books.

> **In-Protocol Companion Resource:** You can also read `cenaly://guide/tasks-projects` and `cenaly://guide/accounting-books` via MCP `resources/read`.

---

## 1. Critical Guardrails & Common Mistakes to Avoid

### A. Management Projects (`books_mgmt_*`) vs Team Tasks (`team_*`) vs CRM Deals (`crm_deals_*`)
Do not confuse the three project/pipeline contours in Cenaly:
- **Management Projects (`books_mgmt_projects_list`, `books_mgmt_project_save`, `books_mgmt_report`)**: Scoped to a **legal entity** (`entityId` from `books_entities`). A management project is a financial slice of the entity's management book (`book="mgmt"`) defined by matching rules (`"center"`, `"location"`, `costCenter`, `"counterparty"`) and a date window (`from..to` in `YYYY-MM`) to track project P&L and margins.
- **Team Task Board (`team_tasks_list`, `team_task_add`, etc.)**: Scoped to a **location** (`locationId` from `list_locations`). Operational tasks, checklists, and routines for employees.
- **CRM Sales Deals (`crm_deals_list`, `crm_deal_save`, `crm_deals_report`)**: Scoped to a **location** (`locationId`) and **counterparty** (`counterpartyId`). Sales funnel stages and revenue forecast.

### B. Optimistic Concurrency (`baseRev`) on Project Updates
- `books_mgmt_projects_list` returns the current directory revision `rev=N` (an integer).
- Whenever you update or delete an existing project via `books_mgmt_project_save`, you **must** pass `baseRev: rev`.
- If a colleague edited the project directory concurrently, the server returns `409 projects_stale` — re-read `books_mgmt_projects_list`, merge changes, and retry with the fresh `rev=N`.

### C. Mandatory Two-Step `confirmToken` (`mct1.*`) When Deleting a Project
- Creating or updating a project (`op: "put"`) is an `R1` operation (still confirm parameters with the user first).
- Deleting a project (`op: "delete"`) is an `R2` (`riskWhy="delete"`, `confirmMode="token_required"`) operation that **requires a server-minted `mct1.*` `confirmToken`**:
  1. Call `books_mgmt_project_save` with `{ entityId, op: "delete", id: "<projectId>", baseRev: rev, dryRun: true }`.
  2. Show the returned preview to the user and ask for explicit confirmation.
  3. Call `books_mgmt_project_save` with the **exact same arguments** (without `dryRun`) plus `confirmToken` (valid for 1 hour). Calling `op: "delete"` without `confirmToken` or `dryRun: true` fails with `409 confirm_token_required`.

---

## 2. Exact Call Chains by Workflow

### Workflow 1: Inspecting Management Structure (Articles & Cost Centers / ЦФО)
1. If `entityId` is not yet known, call `books_entities` (`{}`) and `books_list` (`{ entityId }`).
2. Call `books_mgmt_structure` with `{ entityId, book?, month?: "YYYY-MM" }`.
   - Returns the P&L article tree, cash-flow (ДДС) article tree, cost center (ЦФО) hierarchy, and account bindings effective in that month.
   - If the response shows `initialized: false`, management accounting structure has not been set up for this entity yet — inform the user to initialize the template in **Admin → Accounting → Management Structure**.

### Workflow 2: Listing, Creating, Updating & Deleting Management Projects
1. **List Active & Archived Projects**:
   - Call `books_mgmt_projects_list` with `{ entityId, book?, q?, includeArchived: true, limit: 50 }`.
   - Record the returned `rev=N` integer (`baseRev`) and inspect each project's `"id"`, `"name"`, `"from"`, `"to"`, and `match[]` rules.
2. **Create or Update a Project (`op: "put"`)**:
   - Verify valid cost center IDs from `books_mgmt_structure`, location IDs from `list_locations`, or counterparty IDs from `crm_find_counterparties`.
   - Every condition in `project.match` (1–20 items) must specify at least one of `{ center, location, costCenter, counterparty }`.
   - Confirm the project definition with the user, then call `books_mgmt_project_save`:
     ```json
     {
       "entityId": "ent_...",
       "op": "put",
       "baseRev": 4,
       "project": {
         "id": "branch-launch-q4",
         "name": "Q4 Flagship Launch",
         "from": "2026-10",
         "to": "2026-12",
         "match": [
           { "center": "cc_launch", "location": "loc_flagship" }
         ],
         "responsible": "CFO",
         "archived": false,
         "note": "Capex and launch operating expenses"
       }
     }
     ```
3. **Delete a Project (`op: "delete"`, two-step `mct1.*`)**:
   - Step 1 (Preview): `books_mgmt_project_save` with `{ entityId, op: "delete", id: "branch-launch-q4", baseRev: 5, dryRun: true }`.
   - Step 2 (Confirm with User): Present the project details and ask for confirmation.
   - Step 3 (Execute): `books_mgmt_project_save` with `{ entityId, op: "delete", id: "branch-launch-q4", baseRev: 5, confirmToken: "mct1...." }`.

### Workflow 3: Project P&L, Management Cash Flow (ДДС) & Breakeven Analysis (`books_mgmt_report`)
1. **Entity-Wide Management P&L & Cash Flow**:
   - Call `books_mgmt_report` with `{ entityId, from: "YYYY-MM", to: "YYYY-MM", view: ["pnl", "cashflow"], location? }` (window up to 36 months).
2. **Single-Project P&L**:
   - Call `books_mgmt_report` with `{ entityId, from: "YYYY-MM", to: "YYYY-MM", view: ["pnl"], project: "<projectId>" }`.
   - Note: `"project"` filtering applies to the `"pnl"` view.
3. **Breakeven Analysis**:
   - Call `books_mgmt_report` with `{ entityId, from: "YYYY-MM", to: "YYYY-MM", view: ["breakeven"], target?: 500000 }` (`"target"` in minor currency units).
4. **Drill Down to Underlying Book Entries (`explain: true`)**:
   - To explain why a specific cell in `books_mgmt_report` has a given amount, call `books_mgmt_report` with `{ entityId, from: "YYYY-MM", to: "YYYY-MM", view: ["pnl"], explain: true, article: "<articleId>", center?: "<costCenterId>", month: "YYYY-MM" }` (or `line: "revenue" | "cogs" | "unmapped"`).
   - Use `snap: "<snapshotId>"` from the previous response to pin the exact snapshot while drilling down.

### Workflow 4: Budgets & Plan-vs-Actual Variance Analysis (`books_budgets_list` → `books_budget_planfact`)
1. **Discover Budgets & Versions**:
   - Call `books_budgets_list` with `{ entityId, book? }` to list all P&L and cash-flow budgets, scenarios, and version numbers.
   - Optionally call `books_budgets_list` with `{ entityId, budgetId: "<budgetId>", version? }` to inspect the budget lines of a specific version.
2. **Compute Plan-vs-Actual Matrix**:
   - Call `books_budget_planfact` with `{ entityId, budgetId: "<budgetId>", version?, baseline? }`.
   - Returns plan, actual, absolute variance, and percentage variance across `"article × cost center × month"` (plus cash balances for cash budgets).
3. **Explain Variance Drivers (`explain: true`)**:
   - For the largest unfavorable or favorable variances, call `books_budget_planfact` with `{ entityId, budgetId: "<budgetId>", explain: true, month: "YYYY-MM", article: "<articleId>", center?: "<costCenterId>" }` (or `noCenter: true` for lines without a cost center) to list the exact accounting documents behind that cell.

### Workflow 5: Book-to-Book Reconciliation Bridge (`books_bridge_get`)
When an entity keeps both a management book (`"mgmt"`) and a statutory or IFRS book (`"statutory"`, `"ifrs"`), use `books_bridge_get` to explain why net profit or equity differs between two books:
1. Call `books_bridge_get` with `{ entityId, from?: "<sourceBookId>", to?: "<targetBookId>", period: "YYYY-MM" | "YYYY-Qn" | "YYYY", currency? }`. (If only one book pair is mapped, `"from"` and `"to"` can be omitted.)
2. The response decomposes `target = source + recognition + measurement + classification + fx + manual + unexplained`.
3. If `books_bridge_get` returns `409 bridge_no_mapping`, the mapping between those two books is not configured yet. If it returns `{ queued: true }`, a background recalculation was triggered — wait a few seconds and call again.
4. Pass `line: "<bridgeLineId>"` (or `facts: "all"` on smaller periods) to drill down to the individual documents causing the book-to-book difference.
