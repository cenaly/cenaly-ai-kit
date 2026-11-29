---
name: cenaly-integrator
description: End-to-end 2-hour integrator and agency playbook for onboarding, configuring, and auditing a new client business location in Cenaly across any of the 17 verticals: discovery, vertical terminology, storefront appearance, catalog structure, external widgets ("My Site"), starter AI knowledge base, recurring shift checklists, team tasks, and Cenaly Books v2 accounting readiness. Activate whenever an integrator, agency, or business owner asks to set up a new location, launch a new client, or run a full onboarding audit.
---

# Integrator Playbook: Launch & Audit a Client Location in 2 Hours (`cenaly-integrator`)

Use this skill whenever an integrator, implementation partner, agency, or business owner asks to **onboard a new client**, **set up a new business location from scratch**, or **run a full launch readiness audit** across storefront, catalog, widgets, knowledge base, team routines, and accounting.

> **In-Protocol Companion Prompt & Resources:** You can invoke the built-in MCP prompt `prompt="onboard_new_location"` and read `cenaly://account/vertical-profile` + `cenaly://guide/overview`.

---

## 1. Integrator Principles & Safety Rules

1. **Discovery Before Any Write**: Always complete **Phase 1 (Read-Only Discovery)** and present a structured 2-hour launch plan tailored to the client's vertical (`businessType`), preset (`"clinic"` or `"auto_service"`), country, currency, and cloud contour (`"aws"` vs `"yc"`) before calling any write tool.
2. **Respect Vertical Terminology**: Read `locations[].terms` from `cenaly://account/vertical-profile`. Never talk about "dishes", "tables", or "menus" when onboarding a clinic (`"patient"`, `"doctor"`, `"cabinet"`, `"appointment"`), a retail store (`"product"`, `"catalog"`, `"customer"`), a hotel (`"room"`, `"floor"`, `"guest"`, `"reservation"`), an education center (`"course"`, `"student"`, `"teacher"`, `"lesson"`), or a pickup point (`"parcel"`, `"cell"`, `"recipient"`).
3. **Stage Writes with Explicit Checkpoints**: Group mutations into logical phases. Present each phase's changes to the user and wait for approval before executing `R1` or `R2` tools.
4. **Honest Cloud & Role Boundaries**:
   - On `cenaly.ru` (Yandex Cloud), Static Website Builder (`website_*`) and creating brand-new catalog items via `catalog_item_upsert_draft` (without `itemId`) are unavailable (`501`) — use the built-in storefront (`get_site_settings` / `update_site_settings`), CMS pages (`website_pages_list` with `source: "cms"`), and existing item updates.
   - On `cenaly.ge`, verify `aiConsentGranted: true` in `cenaly://account/vertical-profile` before running `kb_*` or `website_edit_draft` (`403 ai_consent_required` if not yet signed by the owner).

---

## 2. The 5-Phase Launch Playbook (Exact Call Chains)

### Phase 1 (0–15 min): Discovery & Vertical Profile Audit (`R0` Only)
Run these read-only calls in parallel to build a complete picture of the account:
1. Read `cenaly://account/vertical-profile` (or call `list_locations` and `list_mcp_endpoints`).
   - Identify target `locationId`, uppercase `"domain"` code, `businessType`, `termsPreset`, `"country"`, `"currency"`, `"timezone"`, `"cloud"`, `"scope"`, and whether `/pbx-api/mcp` telephony is enabled.
2. Call `get_site_settings` with `{ domain: "<DOMAIN>" }` to inspect storefront title, `settings.businessType`, delivery/booking toggles, appearance, and SEO fields.
3. Call `catalog_categories_list` (`{ locationId }`) and `catalog_items_search` (`{ locationId, status: "all", limit: 50 }`) to see existing categories and items (`"dish"`, `"product"`, or `"service"`).
4. Call `widgets_status_list` (`{ locationId }`), `triggers_list` (`{ locationId }`), and `kb_list_collections` (`{}`) to check customer-facing widgets, automations, and knowledge-base collections.
5. Call `team_members` (`{}`) and `team_templates_list` (`{ locationId }`) to check the employee roster and recurring shift routines.
6. Call `books_entities` (`{}`) → if one or more legal entities exist, call `books_readiness` (`{ entityId }`) and `books_list` (`{ entityId }`) to check Cenaly Books v2 setup and country pack status.

**Checkpoint 1**: Present the **Discovery Summary & Gap Table** to the user and ask for confirmation to proceed with Phase 2.

---

### Phase 2 (15–40 min): Storefront Appearance, Legal Docs & External Widgets
1. **Visual Template & Storefront Settings**:
   - Optional template: call `list_site_templates` (`{}`), let the user pick a `templateId`, confirm, and call `apply_site_template` (`{ domain: "<DOMAIN>", templateId }`, `R2` publish).
   - Patch storefront settings (`R1`): call `update_site_settings` with `{ domain: "<DOMAIN>", patch: { pageTitle: "...", settings: { businessType: "...", cookiesEnabled: true, ... } } }` (deep-merges only provided keys).
   - Optional subdomain rename (`R2` publish, owner-only): check with `check_domain_availability` (`{ candidate: "...", domain: "<DOMAIN>" }`), warn about existing QR codes/URLs, get explicit confirmation, and call `rename_site_domain`.
   - If the client uses a custom multi-page Astro site on AWS: inspect `website_list` → `website_get` → `website_pages_list` (`source: "builder"`), apply changes to the draft via `website_edit_draft`, and review the diff via `website_publish_preview`.
2. **Website Legal Documents Check (Owner-Only)**:
   - Call `legal_docs_list` (`{ locationId }`) and `legal_docs_get` (`{ locationId, docType: "privacy" | "terms" }`) to verify published privacy policy and public offer/terms.
3. **Configure External Widgets ("My Site")**:
   - For each relevant widget (`"chat"`, `"booking"`, `"appointments"`, `"popups"`, `"cookies"`, `"help_center"`), always call `widget_config_get` (`{ locationId, widget }`) first.
   - Apply configuration via `widget_config_update` (`{ locationId, widget, enabled: true, config: { ... } }`, `R1`) — preserving the full object for `"popups"` and `"help_center"`.
   - Call `widget_embed_snippet_get` (`{ locationId, verifyUrl?: "https://client-site.example" }`) to deliver the ready-to-paste HTML `<script>` loader tag and verify live installation.

---

### Phase 3 (40–75 min): Catalog Structure, Draft Items & Initial Stock Check
1. **Create or Update Catalog Items (`catalog_item_upsert_draft`, `R1`)**:
   - Map items to existing `categoryId` values from `catalog_categories_list`.
   - On AWS brands, create starter draft items (`published: false` until reviewed in Admin) or update existing items (`itemId` provided) with `{ locationId, categoryId, name, nameTranslations, description, descriptionTranslations, price, itemType: "product" | "dish" | "service", sku?, barcode?, durationMinutes? }`.
   - Put any out-of-stock items on the temporary stop-list via `catalog_stoplist_set` (`{ locationId, itemId, stoplist: true }`).
2. **Warehouse & Content Pages**:
   - Check initial stock levels and below-minimum thresholds via `inventory_stock_list` (`{ locationId, onlyBelowMin: true }`) and recent receipts via `inventory_docs_list` (`{ locationId, month: "YYYY-MM" }`).
   - Optionally prepare a launch announcement draft via `blog_posts_save_draft` (`{ locationId, slug: "welcome", title: "...", bodyHtml: "..." }`).

---

### Phase 4 (75–95 min): Starter Knowledge Base & Visitor Triggers
1. **Knowledge Base Collections & Rules (`kb_*`)**:
   - Inspect existing collections with `kb_list_collections` (`{}`).
   - Create or update a customer-facing collection via `kb_collection_save` (`{ name: "Customer FAQ & Policies", purposes: ["site_chat", "secretary"], scope: "all", access: "external" }`, `R1`).
   - Populate core business rules (hours, delivery/booking terms, cancellation policy, parking, payment methods) via `kb_add_note` (`{ title: "...", body: "...", form: "rule" | "qa", question?: "..." }`, `R1`) or upload full policy documents via `kb_upload_document` (`R1`).
   - Verify retrieval quality with `kb_search` (`{ query: "working hours and booking deposit" }`) and check the review queue with `kb_drafts_list` (`{}`).
2. **Visitor Trigger Drafts (`triggers_*`)**:
   - Read current revision `rev=N` via `triggers_list` (`{ locationId }`).
   - Create a safe draft welcome or lead-capture trigger via `triggers_save_draft` (`{ locationId, rev, message: { name: "First-visit greeting", ... } }`, `R1`).
   - Only call `triggers_toggle` (`status: "active"`, `R2` outbound) if the client explicitly asks to activate the trigger immediately.

---

### Phase 5 (95–120 min): Team Tasks, Shift Routines, CRM & Accounting Readiness
1. **Team Board & Recurring Routines (`team_*`, `workchat_*`)**:
   - Check available recurring templates via `team_templates_list` (`{ locationId }`). If the client wants to test an opening routine now, confirm and call `team_template_apply` (`{ locationId, templateId }`) once.
   - Create a structured go-live checklist task for the location manager via `team_task_add` (`{ locationId, title: "Go-live verification checklist", noteFormat: "html", note: "<ul data-type=\"taskList\">...</ul>", priority: "high", assigneeName? }`).
   - Optionally post a welcome summary to the team channel via `workchat_channels_list` → `workchat_post_message`.
2. **CRM & Documents Sanity Check (`crm_*`, `doc_*`, `bank_*`)**:
   - Check document templates (`doc_templates_list` with `{ locationId }`), commercial print forms (`crm_print_forms_list` with `{ locationId }`), and loaded bank statement accounts (`bank_list_accounts` with `{ locationId }`).
3. **Cenaly Books v2 & Management Structure Check (`books_*`)**:
   - For each `entityId` from `books_entities`:
     - Verify `books_readiness` (`{ entityId, period: "YYYY-MM" }`), `books_chart` (`{ entityId }`), and `books_opening_get` (`{ entityId, mode: "both", formats: true }`).
     - Check management accounting readiness via `books_mgmt_structure` (`{ entityId }`) and `books_mgmt_projects_list` (`{ entityId }`). If the client wants a dedicated launch project for tracking opening capex/opex, confirm and create it via `books_mgmt_project_save` (`{ entityId, op: "put", baseRev, project: { ... } }`).
     - List the prioritized post-launch accounting actions via `books_actions` (`{ entityId, period: "YYYY-MM" }`).
