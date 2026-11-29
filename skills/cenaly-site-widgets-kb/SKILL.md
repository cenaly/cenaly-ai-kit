---
name: cenaly-site-widgets-kb
description: Configure and audit a business's online presence and AI knowledge in Cenaly (38 tools across domains "site" and "kb"): location storefront settings, design templates, subdomain rename, Static Website Builder (AWS), embeddable external site widgets ("My Site"), automated trigger campaigns, blog posts, guest reviews, and AI Knowledge Base collections, documents, rules, and Q&A. Activate whenever the user asks about their storefront, website, widgets, embed snippet, pop-ups, trigger messages, blog, guest reviews, or knowledge base.
---

# Storefront, Website Builder, External Widgets, Triggers & Knowledge Base (`cenaly-site-widgets-kb`)

Use this skill whenever the user wants to inspect or configure their **location storefront** (`get_site_settings`, `update_site_settings`, `list_site_templates`, `apply_site_template`, `check_domain_availability`, `rename_site_domain`), **Static Website Builder** (`website_*`), **embeddable widgets ("My Site")** (`widgets_status_list`, `widget_*`), **automated trigger messages** (`triggers_*`), **blog & guest reviews** (`blog_posts_*`, `reviews_*`), or **AI Knowledge Base** (`kb_*`).

> **In-Protocol Companion Resource:** You can also read `cenaly://guide/site-widgets-kb` via MCP `resources/read`.

---

## 1. Critical Guardrails & Common Mistakes to Avoid

### A. Pick the Right Web Contour (Storefront vs Website Builder vs External Widgets)

| Web Contour | When to Use | Cloud & Role Constraints | Tools |
|---|---|---|---|
| **1. Location Storefront & CMS** | Built-in Cenaly storefront, QR/online catalog, booking page, CMS pages, blog, reviews, and legal docs | AWS & `cenaly.ru` (Yandex Cloud) | `get_site_settings`, `update_site_settings`, `list_site_templates`, `apply_site_template`, `check_domain_availability`, `rename_site_domain`, `website_pages_list` (`source="cms"`), `website_page_get` (`source="cms"`), `blog_posts_list`, `blog_posts_get`, `blog_posts_save_draft`, `reviews_list`, `reviews_reply_draft`, `legal_docs_list`, `legal_docs_get` |
| **2. Static Website Builder** | Custom multi-page Astro websites (`*.site.cenaly.com`) edited via AI instructions | International AWS brands only (`501 website_builder_aws_only` on `cenaly.ru`); **Account Owner only** | `website_list`, `website_get`, `website_pages_list` (`source="builder"`), `website_page_get` (`source="builder"`), `website_edit_draft`, `website_publish_preview` |
| **3. External Site Widgets ("My Site")** | Embeddable `<script>` widgets (chat, booking, appointments, pop-ups, cookies, help center) installed on an external site or storefront | AWS & `cenaly.ru` (any vertical, including `"widgets"` and `"chat"`) | `widgets_status_list`, `widget_config_get`, `widget_config_update`, `widget_embed_snippet_get` |
| **4. Trigger Messages & Chains** | Event-driven pop-ups, chat messages, emails, web push, and messenger campaigns | AWS & `cenaly.ru` | `triggers_list`, `triggers_get`, `triggers_stats`, `triggers_save_draft`, `triggers_toggle` |
| **5. Knowledge Base (KB)** | Collections, documents, rules, and Q&A powering site chat, AI secretary, call coach, and internal assistants | AWS & `cenaly.ru`; requires written AI consent where `aiConsentRequired: true` (`cenaly.ge`) | `kb_list_collections`, `kb_collection_save`, `kb_list_documents`, `kb_get_document`, `kb_search`, `kb_ask`, `kb_add_note`, `kb_note_update`, `kb_upload_document`, `kb_add_url`, `kb_delete_document`, `kb_drafts_list` |

### B. Full-Object Replacement Trap in `widget_config_update`
Always call `widget_config_get` before `widget_config_update`:
- For `widget: "chat"`, `"config"` performs a partial merge of editable chat keys (`"greeting"`, `"launcher"`, `"panel"`, `"quickActions"`, `"workingHours"`, `"botMode"`, etc.) while preserving webhooks.
- For **`widget: "popups"`**, `"config"` replaces the **entire** `webEngagement` object — you **must** read `widget_config_get` first and preserve existing pop-up rules when adding or editing one!
- For **`widget: "help_center"`**, `config: { categories, portal }` replaces the **entire** help center structure — read it via `widget_config_get` first!

### C. Draft-Only Publishing Boundaries & High-Impact `R2` Confirmations
- **Drafts never go live automatically**:
  - `website_edit_draft` (`R1`) edits only the **draft** preview site; `website_publish_preview` (`R0`) shows the diff between draft and live. Live publication happens in **Admin → Website**.
  - `blog_posts_save_draft` (`R1`) creates or edits **draft** posts only (`409 post_already_published` if already published — create a new draft instead; publication happens in **Admin → Pages**).
  - `reviews_reply_draft` (`R1`) saves a private draft reply and internal note; it never sends anything to the guest.
  - `triggers_save_draft` (`R1`) always saves a trigger in `"draft"` (switched off) status (`409 trigger_active` if currently active — pause it with `triggers_toggle` first).
- **Mandatory User Confirmation for `R2` Tools (`destructiveHint: true` / `openWorldHint: true`)**:
  - `triggers_toggle` with `status: "active"` immediately starts sending automated messages/pop-ups to real visitors. Show the trigger rules and variants first and get explicit confirmation.
  - `rename_site_domain` permanently changes the location's subdomain and **breaks all previously printed QR codes and links**. Always run `check_domain_availability` first and get explicit owner confirmation.
  - `apply_site_template` overwrites the storefront visual theme (`webAppearance`, `cardLayout`, `webTemplateId`). Ask the user first.
  - `kb_add_url` launches an external website crawler, and `kb_delete_document` deletes a KB document — confirm with the user first.

### D. `kb_search` (`R0` Free) vs `kb_ask` (`R1` Paid AI Balance) & Georgian AI Consent (`cenaly.ge`)
- **Prefer `kb_search` (`R0`) over `kb_ask` (`R1`)**: `kb_search` is free, works in `scope="account:read"` sessions, and returns the top matching passages with `docId` (read full text via `kb_get_document`). `kb_ask` (`riskWhy="billing"`) runs an internal RAG LLM call that **charges the account's AI balance** and is blocked in `account:read`.
- **Written AI Consent on `cenaly.ge`**: Under Georgian law (Law No. 3144 Art. 37(2)(d)), all `kb_*` tools and `website_edit_draft` require the account owner's written AI consent (`consents/ai.json`). If missing, the server returns `403 ai_consent_required` — direct the owner to **Settings → AI features** (`https://cenaly.ge/legal/ai-consent`).

---

## 2. Exact Call Chains by Workflow

### Workflow 1: Storefront Configuration, Design Templates & Subdomain Rename
1. Call `list_locations` to get the location's uppercase `"domain"` code (e.g., `"MYSTORE"`).
2. Call `get_site_settings` with `{ domain: "MYSTORE" }` to inspect `pageTitle`, `settings.businessType`, feature toggles (`orderingDisabled`, `callWaiterEnabled`, `settings.callback`, `cookiesEnabled`, `deliveryConfig`), `webAppearance`, `cardLayout`, `currencyMarkets`, and retail `shopDisplay`/`shopSeo`/`shopHomeSections`.
3. **Update Settings (`update_site_settings`, `R1`)**:
   - Send only the keys being changed in `"patch"` (deep-merged into the location profile):
     `update_site_settings` with `{ domain: "MYSTORE", patch: { pageTitle: "...", settings: { ... } } }`.
4. **Apply a Curated Design Template (`list_site_templates` → `apply_site_template`, `R2`)**:
   - List templates via `list_site_templates` (`{}`), show the chosen `templateId` to the user, get confirmation, and call `apply_site_template` with `{ domain: "MYSTORE", templateId }`.
5. **Rename Subdomain (`check_domain_availability` → `rename_site_domain`, `R2` owner-only)**:
   - Verify availability via `check_domain_availability` with `{ candidate: "new-name", domain: "MYSTORE" }`.
   - Warn the owner that existing QR codes and links to `"MYSTORE"` will stop working, get explicit confirmation, and call `rename_site_domain` with `{ domain: "MYSTORE", newDomainName: "new-name" }`.

### Workflow 2: Static Website Builder (`website_*`, AWS Owner-Only) & CMS Content Pages
1. **Storefront CMS Pages (Both AWS and `cenaly.ru`)**:
   - Call `website_pages_list` with `{ source: "cms", locationId }` and `website_page_get` with `{ source: "cms", locationId, slug: "about" }` (or `"id"`).
2. **Static Website Builder (AWS Only)**:
   - Call `website_list` with `{ locationId? }` to find `siteId`, `"slug"`, `"status"`, and draft/live URLs.
   - Call `website_get` with `{ siteId, includeChat: true }` and `website_pages_list` with `{ siteId, source: "builder" }`.
   - Read a page's current draft HTML or text: `website_page_get` with `{ siteId, source: "builder", pagePath: "/", textOnly: true }`.
   - Request an AI draft edit (`R1`): `website_edit_draft` with `{ siteId, instruction: "Add a weekday lunch offer banner and update opening hours to 09:00–22:00" }`.
   - Poll the build job via `website_get` with `{ siteId, jobId }` and inspect the draft-vs-live diff via `website_publish_preview` with `{ siteId }`.

### Workflow 3: Embeddable External Site Widgets ("My Site", `widgets_status_list` → `widget_*`)
1. Call `widgets_status_list` with `{ locationId }` to audit all 15+ widget types (chat, cookie banner, pop-ups, table/room booking, appointments, classes, school, online order, help center, legal documents, web call, callback, multi-button, video, live proof).
2. Read a widget's current settings via `widget_config_get` with `{ locationId, widget: "chat" | "popups" | "booking" | "appointments" | "cookies" | "help_center" }`.
3. Update configuration via `widget_config_update` (`R1`) with `{ locationId, widget, enabled?: true, config: { ... } }` (remembering to preserve full objects for `"popups"` and `"help_center"`).
4. Fetch the universal HTML `<script>` embed loader (and optionally live-verify installation on the owner's site) via `widget_embed_snippet_get` with `{ locationId, widgetId?, verifyUrl?: "https://example.com" }`.

### Workflow 4: Automated Trigger Messages & Chains (`triggers_*`)
1. Call `triggers_list` with `{ locationId, kind: "messages" | "chains", status?: "active" | "paused" | "draft" }` and record the document revision `rev=N`.
2. Inspect a trigger's rules and variants via `triggers_get` (`{ locationId, id, kind? }`) and performance metrics via `triggers_stats` (`{ locationId, id, days: 30, kind? }`).
3. Create or update a trigger draft (`R1`):
   - If the trigger is currently `"active"`, pause it first via `triggers_toggle` (`{ locationId, id, status: "paused" }`).
   - Call `triggers_save_draft` with `{ locationId, rev, message: { id?, name, trigger, delay, channel, variants, ... } }` and fix any validation issues returned.
4. Activate a trigger (`R2` outbound): show the trigger summary to the user, get explicit confirmation, and call `triggers_toggle` with `{ locationId, id, status: "active" }`.

### Workflow 5: Blog Drafts & Guest Reviews (`blog_posts_*`, `reviews_*`)
1. **Blog Posts**:
   - `blog_posts_list` (`{ locationId, status?: "draft" | "published" | "scheduled", search? }`) → `blog_posts_get` (`{ locationId, id? | slug? }`) → `blog_posts_save_draft` (`{ locationId, id?, slug, title, excerpt, bodyHtml, seoTitle?, seoDescription?, faq? }`).
2. **Private Guest Reviews**:
   - `reviews_list` (`{ locationId, status?: "new" | "seen" | "resolved", maxRating?: 3, hasOpenCase?: true }`) → `reviews_reply_draft` (`{ locationId, reviewId, draftReply: "...", internalNote?: "..." }`).

### Workflow 6: Knowledge Base Full Cycle (`kb_*`)
1. **Audit Collections, Documents & Unreviewed Drafts**:
   - `kb_list_collections` (`{}`) — inspect collections and channel routing (`"site_chat"`, `"secretary"`, `"coach"`, `"assistant"`, `"learning"`, `"mail"`, `"translator"`, `"negotiator"`).
   - `kb_list_documents` (`{ folder? }`) — list all documents and processing status (`"processing"` → `"ready"`).
   - `kb_drafts_list` (`{ includeAnswerFixes: true, includeCollectionProposals: true }`) — inspect notes awaiting review (`reviewRequired`) and complaints about assistant answers.
2. **Search & Read Knowledge (`kb_search` → `kb_get_document`)**:
   - Call `kb_search` with `{ query: "...", topK: 10, collectionId? }`, then `kb_get_document` with `{ docId, offset?: 0, maxChars?: 20000 }`. (Only call `kb_ask` if the user explicitly wants an in-app RAG answer charged to their AI balance.)
3. **Add or Update Rules, Q&A & Documents**:
   - Short rule or Q&A (≤ 8,000 chars, `R1`): `kb_add_note` with `{ title, body, form: "rule" | "qa", question?, folder? }`.
   - Two-step CAS update of an existing note (`kb_note_update`, `R1`):
     1. Call `kb_note_update` without `expectedRevision` (or read `kb_drafts_list`) to obtain the current revision string.
     2. Call `kb_note_update` with `{ docId, mode: "append" | "replace", expectedRevision, body, title? }`.
   - Long documents or binary files (PDF/DOCX/MD ≤ 4 MB, owner-only `R1`): `kb_upload_document` with `{ fileName, content? | contentBase64?, folder? }`.
   - Create or update a collection (`kb_collection_save`, `R1`): read `kb_list_collections` first, then call `kb_collection_save` with `{ id?, name, description?, purposes: ["site_chat"], scope: "all" | "subset", folders?, docIds?, access: "external" | "internal", routing? }`.
