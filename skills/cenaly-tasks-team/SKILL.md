---
name: cenaly-tasks-team
description: Manage team task boards, subtasks, rich HTML checklists, recurring shift routines, in-task approvals, email linking, internal team chat, and CRM sales pipeline deals and activities (24 tools across domains "tasks" and "crm"). Activate whenever the user asks to check or assign employee tasks, run a stand-up, apply a shift checklist template, message colleagues in internal work chat, or track CRM sales deals and follow-up activities.
---

# Team Tasks, Checklists, Work Chat & CRM Sales Pipeline (`cenaly-tasks-team`)

Use this skill whenever the user wants to manage **employee tasks and checklists** (`team_*`, 14 tools), communicate in **internal team work chat** (`workchat_*`, 4 tools), or track **CRM sales pipeline deals and counterparty follow-up activities** (`crm_deals_*`, `crm_activities_*`, 6 tools).

> **In-Protocol Companion Resource:** You can also read `cenaly://guide/tasks-projects` via MCP `resources/read`.

---

## 1. Critical Guardrails & Common Mistakes to Avoid

### A. Choose the Right Execution Contour
- **Team Task Board (`team_*`)**: Scoped to `locationId` (from `list_locations`). Use for internal employee assignments, subtasks, rich interactive checklists, recurring shift opening/closing routines, and in-task purchase/write-off approvals.
- **Internal Team Work Chat (`workchat_*`)**: Scoped to `channelId` (from `workchat_channels_list`) or direct messages (`recipientSub` / `recipientName`). Strictly internal team messaging — guests and external customers never see it.
- **CRM Sales Deals & Activities (`crm_deals_*`, `crm_activities_*`)**: Scoped to `locationId` + `counterpartyId` (from `crm_find_counterparties` or `crm_counterparty_get`). Use for commercial B2B/B2C sales pipeline stages (`"new"` → `"qualified"` → `"proposal"` → `"negotiation"` → `"won"` / `"lost"`) and counterparty interaction logs (`"note"`, `"call"`, `"meeting"`, `"task"`).
- **Management Accounting Projects (`books_mgmt_*`)**: Scoped to `entityId` (from `books_entities`). Use for financial P&L tracking by cost center (ЦФО) — see skill `cenaly-mgmt-projects`.

### B. Automatic Team Translation (Never Duplicate Languages in One Task)
- When creating or updating tasks (`team_task_add`, `team_task_update`) or commenting (`team_task_comment`), write `"title"` and `"note"` in **one single language** (the language the assignee reads, or the owner's language).
- Never paste bilingual or multi-language duplicates into the same field — when auto-translation is enabled on the board, Cenaly automatically translates tasks and comments for each team member.

### C. Idempotency vs Non-Idempotent Template Instantiation
- `team_task_add` is idempotent by default (`clientKey` is derived from location, parent, title, and description).
- `team_template_apply` (`idempotentHint: false`) creates a brand-new parent task and subtasks on the board **every time it is called**. Never call `team_template_apply` twice for the same shift run, and always confirm with the user before applying a template.
- `workchat_post_message` deduplicates identical messages sent on the same day unless a new `clientMsgId` is provided.

### D. Confirmations & Concurrency Rules
1. **Read-Only Sessions (`scope="account:read"`)**: Only `R0` tools (`team_members`, `team_tasks_list`, `team_task_get`, `team_templates_list`, `team_checklist_report`, `workchat_channels_list`, `workchat_messages_list`, `workchat_search`, `crm_deals_list`, `crm_deals_report`, `crm_activities_list`) are available. Any `R1` call returns `403 scope_read_only`.
2. **In-Task Approvals (`team_task_approval`)**: When `"op"` is `"approve"` or `"reject"`, **always** show the approval request details (`"kind"`, `"amount"`, `"currency"`, requester) to the user and get explicit confirmation before deciding on their behalf. Note that the requester cannot approve their own request.
3. **Deal Optimistic Concurrency (`baseRev`)**: When updating an existing deal via `crm_deal_save` (`dealId` provided), always pass `baseRev` from `crm_deals_list`. Concurrent edits return `409 deal_conflict` with the current deal state. Moving a deal to `stage: "lost"` requires `lostReason` (`"price"`, `"competitor"`, `"no_budget"`, `"no_response"`, `"timing"`, `"not_fit"`, or `"other"`).

---

## 2. Exact Call Chains by Workflow

### Workflow 1: Team Stand-Up, Task Discovery & Result Verification
1. Resolve `locationId` via `list_locations` (or `cenaly://account/vertical-profile`).
2. Call `team_members` (`{}`) to get the roster of employees (`"sub"`, `"name"`, `"role"`, and assigned locations).
3. Call `team_tasks_list` with `{ locationId, status: "active" }` (or `status: "all"`, `assigneeSub?`, `assigneeName?`, `parentId?: ""`, `updatedSince?`, `query?`).
4. For any task whose result, checklist progress, or blocker needs inspection, call `team_task_get` with `{ locationId, taskId, history: true }`.
   - Inspect `checklist[]` (`itemId`, text, `checked`, who/when ticked), assignee comments, photo attachment keys, subtasks, and the event history log.

### Workflow 2: Creating Tasks with Rich HTML Checklists & Managing Hierarchy
1. **Create Task or Subtask (`team_task_add`, `R1`)**:
   - Confirm task assignments with the user when creating batches, then call `team_task_add`:
     ```json
     {
       "locationId": "loc_...",
       "title": "Audit cold-storage temperature logs",
       "note": "<p>Verify and record all 3 sensors before 11:00:</p><ul data-type=\"taskList\"><li data-checked=\"false\">Walk-in chiller #1 (0..+4 °C)</li><li data-checked=\"false\">Freezer #2 (-18 °C)</li><li data-checked=\"false\">Upload photo of signed paper log</li></ul>",
       "noteFormat": "html",
       "priority": "high",
       "dueDate": "2026-11-29",
       "assigneeName": "Giorgi"
     }
     ```
   - Pass `parentId: "<taskId>"` to create a subtask under an existing task (up to 4 levels deep).
2. **Tick or Untick Checklist Items (`team_task_note_check`, `R1`)**:
   - Read `checklist[].itemId` from `team_task_get`, then call `team_task_note_check` with `{ locationId, taskId, itemId, checked: true }`.
3. **Update Fields or Comment (`team_task_update`, `team_task_comment`, `R1`)**:
   - `team_task_update` with `{ locationId, taskId, status?: "open" | "doing" | "done", priority?, dueDate?, title?, note?, assigneeSub? }` (pass `assigneeSub: ""` to unassign).
   - `team_task_comment` with `{ locationId, taskId, text: "..." }` to post feedback or questions to the assignee.
4. **Move in Tree or Change Section (`team_task_move`, `R1`)**:
   - `team_task_move` with `{ locationId, taskId, parentId?: "", afterId?: "", status?: "open" | "doing" | "done" }`.
   - Moving a task to `"done"` enforces the board's completion requirements (photo, note, subtasks, pending approval) and automatically unblocks tasks waiting on this `taskId`.

### Workflow 3: Blocking Tasks, Linking Sent Emails & In-Task Approvals
1. **Block or Unblock a Task (`team_task_block`, `R1`)**:
   - Block on another task: `{ locationId, taskId, kind: "task", ref: "<otherTaskId>", note: "Waiting for inventory count" }` (auto-unblocks when `<otherTaskId>` moves to `"done"`).
   - Block on a colleague: `{ locationId, taskId, kind: "person", refName: "Nino", note: "Needs manager sign-off" }`.
   - Block on an external dependency: `{ locationId, taskId, kind: "external", note: "Waiting for supplier delivery" }`.
   - Unblock: `{ locationId, taskId, unblock: true }`.
2. **Link a Sent Email Thread to a Task (`mail_send` → `team_task_mail_link`, `R1`)**:
   - First send the email via `mail_send` (after user confirmation of recipients and body) and capture the returned `messageId`.
   - Call `team_task_mail_link` with `{ locationId, taskId, messageId, to: "supplier@example.com", mailboxId?, threadId?, subject? }` so incoming replies are linked to the task card and help unblock it.
3. **Request or Decide In-Task Approvals (`team_task_approval`, `R1`)**:
   - Request approval: `{ locationId, taskId, op: "request", kind: "purchase" | "writeoff" | "discount" | "repair" | "other", amount: 1500.50, currency: "GEL", approverName?: "Andrey" }`.
   - Approve or reject (after explicit user confirmation): `{ locationId, taskId, op: "approve" | "reject", note: "Approved within Q4 maintenance budget" }`.

### Workflow 4: Recurring Shift Checklist Templates (`team_templates_list` → `team_template_apply` → `team_checklist_report`)
1. Call `team_templates_list` with `{ locationId }` to inspect configured routines (`templateId`, title, items, target role, trigger, last run).
2. Call `team_checklist_report` with `{ locationId, from: "YYYY-MM-DD", to: "YYYY-MM-DD" }` to audit completion rates and per-employee execution counts over the last 7–30 days.
3. When the user confirms instantiating a routine onto the board now, call `team_template_apply` once with `{ locationId, templateId, assigneeSub? | assigneeName? }`.

### Workflow 5: Internal Team Work Chat (`workchat_*`)
1. Call `workchat_channels_list` with `{ unreadOnly?: true, locationQuery?: "..." }` to list accessible channels (company, location channels, work groups, DMs) and the colleague roster (`"sub"`, `"name"`, `"role"`, on-shift state).
2. Read messages in a channel via `workchat_messages_list` with `{ channelId, limit: 50, beforeTs? }`, or search across accessible channels via `workchat_search` with `{ query: "delivery", channelId?, months: 6 }`.
3. Post a message via `workchat_post_message`:
   - To a channel: `{ channelId, text: "...", replyToId?, mentions?: ["<sub1>"] }`.
   - Direct message to a colleague: `{ recipientName: "Giorgi", text: "..." }` (or `recipientSub`).

### Workflow 6: CRM Sales Pipeline Deals & Counterparty Follow-Up Activities (`crm_deals_*`, `crm_activities_*`)
1. **Inspect Funnel & Deals**:
   - List deals: `crm_deals_list` with `{ locationId, counterpartyId?, stage?, ownerSub?, includeClosed?: true }`.
   - Funnel report & monthly forecast: `crm_deals_report` with `{ locationId, month: "YYYY-MM", fromIso?, toIso?, ownerSub? }`.
2. **Create or Update a Deal (`crm_deal_save`, `R1`)**:
   - Call `crm_deal_save` with `{ locationId, counterpartyId, dealId?, baseRev?, title, stage: "new" | "qualified" | "proposal" | "negotiation" | "won" | "lost", amount: "4500.00", currency?, expectedCloseDate: "YYYY-MM-DD", ownerSub?, lostReason?, note? }`.
3. **Log Calls, Meetings, Notes & Follow-Up Tasks (`crm_activities_list` → `crm_activity_save` → `crm_activity_complete`)**:
   - List open CRM tasks across the location (`crm_activities_list` with `{ locationId }`) or a counterparty's full timeline (`crm_activities_list` with `{ locationId, counterpartyId, month? }`).
   - Log an entry or schedule a follow-up task: `crm_activity_save` with `{ locationId, counterpartyId, type: "note" | "call" | "meeting" | "task", text, outcome?: "reached" | "no_answer" | "callback" | "declined", dueDate?: "YYYY-MM-DD", dueTime?: "HH:MM", assigneeSub?, repeat?: "" | "daily" | "weekly" | "monthly", relatedKind?: "deal" | "document" | "contract" | "order", relatedId? }`.
   - Complete or reopen a CRM task: `crm_activity_complete` with `{ locationId, counterpartyId, activityId, done: true }`.
