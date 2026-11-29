---
name: cenaly-crm-docs-refunds
description: Work with Counterparties → Bank statement linking (8 tools in domain "bank"), CRM counterparties, contracts, commercial B2B documents, settlements, debt aging, and reconciliation acts (20 tools in domain "crm"), customer refund letters (refund_parse → refund_apply), general file storage, document templates, rich text/spreadsheets, website legal docs, audit history (17 tools in domain "documents"), and mailboxes (8 tools in domain "mail"). Activate whenever the user asks about counterparties, invoices, acts, quotes, reconciliation acts (акты сверки), CRM bank statement matching, customer refund letters, contracts, document templates, or email threads.
---

# CRM Bank, Counterparties, B2B Documents, Refund Letters, Files & Mail (`cenaly-crm-docs-refunds`)

Use this skill whenever the user works with **Counterparties → Bank** (`bank_*`), **CRM counterparties, contracts, and commercial B2B documents** (`crm_*`), **customer refund letters** (`refund_*`), **Documents → Files, templates, instances, and built-in rich documents/spreadsheets** (`files_*`, `doc_*`, `legal_docs_*`), or **mailboxes** (`mail_*`).

> **In-Protocol Companion Resource:** You can also read `cenaly://guide/crm-vs-books` and `cenaly://guide/overview` via MCP `resources/read`.

---

## 1. Critical Guardrails & Common Mistakes to Avoid

### A. Counterparties → Bank (`bank_*`) vs Accounting → Book Bank (`books_bank_*`)
Never confuse operational CRM bank statement linking with double-entry book bank accounting:

| Feature | Counterparties → Bank (`bank_*`) — **This Skill** | Accounting → Book Bank (`books_bank_*`) — Skill `cenaly-accounting-books` |
|---|---|---|
| **Scope Identifier** | `locationId` or `domain="CODE"` (from `list_locations`) + `accountKey` (from `bank_list_accounts`) | `entityId` (from `books_entities`) + optional `book="<bookId>"` |
| **Row Identifier** | `opId` + `month="YYYY-MM"` (from `bank_search_operations`) | `itemId` (`"bank:..."`) + `month="YYYY-MM"` (from `books_bank_lines`) |
| **Effect of Linking** | Posts payments into the counterparty's CRM receivables/payables ledger (`crm_ledger_get`, `crm_payables_ledger`) and settles CRM invoices (`docId`) | Classifies statement lines by accounting `"class"` + `"attrs"` (or Bank v2 decision) to post double-entry ledger lines (`books_postings`, `books_ledger_lines`) |
| **Tools** | `bank_list_accounts`, `bank_search_operations`, `bank_get_operation`, `bank_suggest_links`, `bank_link_operations`, `bank_upload_statement`, `bank_import_status`, `bank_refresh` | `books_bank_lines`, `books_bank_decide`, `books_bank_v2_preview`, `books_bank_v2_decide` |

- **No Unlink via MCP**: `bank_link_operations` (`R2` money, `destructiveHint: true`) is idempotent per operation, but once linked, an erroneous link can only be undone in the counterparty ledger inside the admin app. Always show the proposed payment link table to the user and get explicit confirmation first.
- **`bank_refresh` is `cenaly.ru` Only**: Direct API sync with Russian banks (`"tochka"`, `"tbank"`, `"raiffeisen"`, `"modulbank"`) works only on the `cenaly.ru` (Yandex Cloud) contour. On all contours, bank statement files (1C, MT940, camt, OFX, CSV, XLSX) can be uploaded via `bank_upload_statement` and monitored via `bank_import_status`.

### B. Commercial Documents: Draft (`crm_doc_save_draft`) vs Irreversible Issue (`crm_doc_issue_preview` → `crm_doc_issue`)
- `crm_doc_save_draft` (`R1`) creates or edits a draft commercial document (`"quote"`, `"invoice"`, `"proforma"`, `"shipment_note"`, `"act"`, `"tax_invoice"`, `"credit_note"`, `"receipt"`). Drafts have no official number, no PDF (`crm_doc_pdf_url` returns `404` on drafts), and do not affect ledgers.
- Issuing a document via `crm_doc_issue` (`R2` money, `confirmMode="token_optional"`) is **irreversible**: it assigns the next official series number, freezes seller/buyer requisites, renders the PDF, and posts receivable debt for shipment notes and acts.
- **Always run `crm_doc_issue_preview` first**, display the readiness check and totals to the user, get explicit confirmation, and pass the returned `issueArgs` and `confirmToken` (`mct1.*`, valid 15 minutes) to `crm_doc_issue`.
- **Never promise automatic external sending**: Neither `crm_doc_issue` nor `doc_template_render_draft` sends documents to the counterparty externally. If the user wants to email the issued PDF, fetch or attach it and confirm recipients/body before calling `mail_send` (`R2` outbound).

### C. Customer Refund Letters: Mandatory Two-Step `rfc1.*` `confirmToken` (`refund_parse` → `refund_apply`)
- `refund_parse` (`R1`, `riskWhy="billing"`, requires `cards.write` and written AI consent on `cenaly.ge`) parses a customer refund letter from Documents (`fileId` / `fileIds`) or plain `"text"`, matches the counterparty, invoice, and original incoming payment, flags risks (such as a payee bank account that differs from the original payer), and mints an `rfc1.*` `confirmToken` (valid 6 hours).
- `refund_apply` (`R2` money, `confirmMode="token_required"`) **requires** `confirmToken` from `refund_parse` and the array of user-approved `"needs_confirmation"` action IDs (`actions: [...]`).
- **Critical Fact**: `refund_apply` only creates the refund request card in CRM (`status="draft" | "review" | "pending_approval" | "approved"`) and attaches the letter. **It never transfers money or creates a bank payment order.**

### D. Optimistic Concurrency & Read-Only Scope (`account:read`)
- **Counterparty cards**: Always pass `expectedRevision` from `crm_counterparty_get` to `crm_counterparty_save` (`409 stale_revision` on concurrent edits; `409 duplicate_tax_id` if the tax ID belongs to another card).
- **Rich documents & spreadsheets**: Always pass `"rev"` from `doc_rich_read` when updating `"content"` in `doc_rich_update` (`409` on conflict).
- **Read-only sessions (`scope="account:read"`)**: Only `R0` tools are permitted. Note that calling `mail_get_message` with `markRead: true` (or any truthy `markRead`) is blocked with `403 scope_read_only`, and calling `doc_instance_pdf` when the signed-in employee is the recipient of an undelivered document is blocked with `403 scope_read_only` because it would record a `"delivered"` legal stamp.

---

## 2. Exact Call Chains by Workflow

### Workflow 1: Reconciling Payments in Counterparties → Bank (`bank_*`)
1. Resolve `locationId` via `list_locations`.
2. Call `bank_list_accounts` with `{ locationId }` to discover `accountKey` values, currencies, covered months, and recent imports.
3. Call `bank_suggest_links` with `{ locationId, accountKey, months: ["YYYY-MM"] }` for automated payment-to-counterparty/invoice suggestions across 1–3 months.
4. Call `bank_search_operations` with `{ locationId, accountKey, from: "YYYY-MM-01", to: "YYYY-MM-31", link: "unlinked" }` (and `bank_get_operation` with `{ locationId, accountKey, month: "YYYY-MM", opId }` for full payment purpose text).
5. For rows without an automatic match, look up counterparties via `crm_find_counterparties` (`{ locationId, inn?: "...", search?: "..." }`) and open invoices via `crm_find_documents` (`{ locationId, counterpartyId, awaitingPayment: true }`).
6. Present a clear verification table (`"date"`, `"amount"`, `"direction"`, `"counterparty"`, `"invoice"`, `"mode"`) and wait for explicit user confirmation.
7. Call `bank_link_operations` with `{ locationId, accountKey, mode: "confirm_suggestions" | "manual", items: [{ opId, month: "YYYY-MM", counterpartyId, docId? }], partyId? }`.

### Workflow 2: Preparing & Issuing B2B Commercial Documents (`crm_doc_*`)
1. Find and verify the counterparty: `crm_counterparty_get` with `{ locationId, search: "..." }` (or `{ locationId, id: "cp_..." }`). If creating or updating requisites first, call `crm_counterparty_save` with `{ locationId, counterparty: { ... }, expectedRevision }`.
2. Check active contracts (`crm_contracts_list` with `{ locationId, counterpartyId }`), current debt/advance balance (`crm_ledger_get` for customers, `crm_payables_ledger` for suppliers), and recent documents (`crm_doc_registry` with `{ locationId, counterpartyId }`); open any of them in full — status, number, parties, lines, totals, related documents — with `crm_doc_get` (`{ locationId, id }`).
3. Check available print layouts via `crm_print_forms_list` (`{ locationId, docType: "invoice" | "act" | "quote" | ... }`).
4. Save a draft (`R1`): `crm_doc_save_draft` with `{ locationId, type: "invoice" | "act" | "quote" | "proforma" | "shipment_note" | "tax_invoice" | "credit_note" | "receipt", counterpartyId, contractId?, printFormId?, lines: [{ name, qty, price: "1250.00", unit?, taxRatePct? }] }`.
5. Run the issue preview (`R0`): `crm_doc_issue_preview` with `{ locationId, id: "<draftDocId>" }`.
6. Show the preview summary, warnings, and totals to the user and ask for explicit confirmation.
7. Issue the document (`R2`): `crm_doc_issue` with `{ locationId, id: "<draftDocId>", confirmToken: "mct1...." }`.
8. Retrieve the 60-minute signed PDF link via `crm_doc_pdf_url` with `{ locationId, id: "<issuedDocId>" }`.

### Workflow 3: Debt Aging & Bilateral Reconciliation Acts (Акты сверки)
1. **Location-Wide Debt Aging**: Call `crm_aging_report` with `{ locationId, side: "receivables" | "payables" | "both", partyId? }` to see current, 1–30, 31–60, 61–90, and 90+ day overdue buckets per counterparty.
2. **Counterparty Ledgers**: Call `crm_ledger_get` (`{ locationId, counterpartyId, partyId? }`) for customer receivables or `crm_payables_ledger` (`{ locationId, counterpartyId, partyId? }`) for supplier bills.
3. **Bilateral Reconciliation Act Preview**: Call `crm_reconciliation_preview` with `{ locationId, counterpartyId, from: "YYYY-MM-DD", to: "YYYY-MM-DD", partyId?, language? }` to inspect opening balance, debit/credit document rows, and closing balance without writing.

### Workflow 4: Processing Customer Refund Letters (`refund_parse` → `refund_apply`)
1. **Locate or Upload the Letter File**:
   - If the refund letter arrived as an email attachment, read the message via `mail_list_mailboxes` → `mail_list_messages` → `mail_get_message` → `mail_get_attachment`, and upload the file into Documents via `files_upload` (`{ locationId, name: "refund-letter.pdf", contentBase64 }`) to obtain `fileId` (or find an existing file via `files_list` / `files_search`).
2. **Parse & Match (`refund_parse`, `R1` billing)**:
   - Call `refund_parse` with `{ locationId, fileId }` (or `fileIds` for multi-page images, or `text: "..."`).
   - If multiple counterparties match or the tax ID is missing, search candidates via `crm_find_counterparties` and re-run `refund_parse` with `{ locationId, fields, counterpartyId, confirmedFields }`.
3. **Present Verification Table & Risk Flags**:
   - Show the user every recognized field with its verbatim quote from the letter, matched counterparty/invoice/original bank payment, payee IBAN/account details, every risk flag, and every `"auto"`, `"needs_confirmation"`, and `"blocked"` plan action.
4. **Apply Refund Request (`refund_apply`, `R2` money, mandatory `rfc1.*` token)**:
   - After the user explicitly confirms the request and specifies which `"needs_confirmation"` actions to include, call `refund_apply` with `{ confirmToken: "rfc1....", actions: ["..."] }`.
   - Inspect existing refund requests at any time via `refund_list` (`{ locationId, status?, live?: true }`) and `refund_get` (`{ locationId, refundId: "rf_..." }`).

### Workflow 5: General Documents, Templates, Rich Text/Spreadsheets, Legal Docs & Audit History
1. **File Storage (`files_*`)**:
   - Browse & search: `files_list` (`{ locationId, folderId? }`), `files_search` (`{ locationId, query }`), `files_get` (`{ locationId, fileId }`).
   - Create & organize: `files_create_folder` (`{ locationId, name, parentId? }`), `files_upload` (`{ locationId, name, content? | contentBase64?, folderId? }`), `files_update` (`{ locationId, fileId, title?, folderId?, content? }`).
   - Delete (`R2` delete — ask user first): `files_delete` (`{ locationId, fileId }`).
2. **Document Templates & Instances (`doc_templates_list` → `doc_template_render_draft` → `doc_instances_list`)**:
   - Call `doc_templates_list` with `{ locationId, category?: "hr" | "customer" | "supplier" | "other", templateId? }` to inspect required fields (`fields[]`) and questionnaire options.
   - Render a draft (`R1`): `doc_template_render_draft` with `{ locationId, templateId, title?, values: { ... }, answers?: { ... }, counterpartyId?, employeeSub?, validFrom?, validUntil? }`.
   - Audit active or expiring instances: `doc_instances_list` (`{ locationId, expiringOnly?: true, withinDays?: 30, status?, counterpartyId? }`), `doc_instance_get` (`{ locationId, instanceId }`), `doc_instance_pdf` (`{ locationId, instanceId }`).
3. **Built-In Rich Text Documents & Univer Spreadsheets (`doc_rich_read` → `doc_rich_update`)**:
   - Read current content and `rev=N`: `doc_rich_read` with `{ locationId, fileId }`.
   - Create new (`fileId` omitted, pass `kind: "text" | "sheet"` and `"title"`) or update existing (`fileId` + `rev=N` from `doc_rich_read` + `content: { html, layout? }` or `{ workbook }`): `doc_rich_update`.
4. **Published Website Legal Documents & Record Change History**:
   - Owner-only legal documents: `legal_docs_list` (`{ locationId }`) and `legal_docs_get` (`{ locationId, docType: "privacy" | "terms" | "returns" | "cookies" | ..., lang?, includeHistory? }`).
   - Structural audit history: `doc_history_list` (`{ locationId, targetKind: "counterparty" | "crm_document" | "crm_contract" | "location_profile", targetId?, diffVersionId? }`).

### Workflow 6: Reading & Sending Email (`mail_*`)
1. Call `mail_list_mailboxes` (`{}`) to list accessible mailboxes (`mailboxId`, address, `accessLevel`, `caps[]`).
2. Read messages: `mail_list_messages` (`{ mailboxId, folder: "incoming" | "sent", unreadOnly?: true }`) → `mail_get_message` (`{ mailboxId, messageId, markRead: false }`) → `mail_get_attachment` (`{ mailboxId, messageId, index: 0 }`).
3. Organize (`R1`): `mail_mark_read` (`{ mailboxId, messageId }`) and `mail_move_message` (`{ mailboxId, messageId, folderId }`).
4. Prepare and send (`R2` outbound — **always confirm recipients, subject, and body with the user first**):
   - Call `mail_get_mailbox_settings` (`{ mailboxId }`) first to inspect the sender display name, signature, and saved templates.
   - After user confirmation, call `mail_send` with `{ mailboxId, to: ["..."], cc?, subject, text, html?, inReplyTo?, appendSignature: true, attachments? }`.
