---
name: cenaly-ops-sales-stock
description: Manage and inspect daily business operations across all 17 Cenaly verticals (29 tools across domains "ops", "account", and "data", plus root-only "partners"): revenue analytics, POS risk alerts, phone-in-money dashboards, catalog categories and items, stop-list ("86"), live and historical orders, warehouse stock and documents, customer cards, table/room reservations, service appointments, staff timesheets, hotel/school/pickup-point summaries, telephony endpoint discovery, and raw account storage. Activate whenever the user asks about daily revenue, sales, orders, menu/catalog items, stop-list, warehouse inventory, customers, bookings, appointments, staff shifts, or vertical operations.
---

# Daily Operations: Revenue, Catalog, Stop-List, Orders, Stock, Customers, Staff & Verticals (`cenaly-ops-sales-stock`)

Use this skill whenever the user asks about **daily business operations** (`domain="ops"`, 21 tools; `domain="account"`, 2 tools; `domain="data"`, 6 tools) — revenue summaries, POS risk alerts, phone-in-money dashboards, catalog items (products, dishes, services, courses, parcels), stop-list ("86"), live and historical orders, warehouse stock levels and inventory documents, customer cards, reservations, appointments, staff rosters and timesheets, vertical modules (Hotel PMS, School, Pickup Point), or raw storage files.

> **In-Protocol Companion Resource:** Always read `cenaly://account/vertical-profile` and `cenaly://guide/overview` first so you use the location's actual `businessType` and terminology slots (`terms.item`, `terms.catalog`, `terms.guest`, `terms.provider`, `terms.visit`).

---

## 1. Critical Guardrails & Common Mistakes to Avoid

### A. Multi-Vertical Terminology & Vertical-Scoped Tools
- **Never assume a restaurant**: A location's `businessType` can be any of the 17 verticals (`"restaurant"`, `"cafe"`, `"bar"`, `"fastfood"`, `"canteen"`, `"retail"`, `"ecommerce"`, `"hotel"`, `"pickup_point"`, `"beauty"`, `"booking_services"` with presets `"clinic"` and `"auto_service"`, `"professional_services"`, `"education"`, `"blog"`, `"corporate_site"`, `"widgets"`, `"chat"`).
- **Vertical-specific read tools**:
  - `reservations_list` applies to food-service locations (`"restaurant"`, `"cafe"`, `"bar"`, `"fastfood"`, `"canteen"`) and `"hotel"` (`kind: "auto" | "table" | "room"`).
  - `appointments_list` applies to `"beauty"`, `"booking_services"` (`"clinic"`, `"auto_service"`), and `"education"`.
  - `vertical_summary` applies to `"hotel"`, `"education"` (`vertical: "school"`), and `"pickup_point"`.

### B. Catalog Drafts (`catalog_item_upsert_draft`) vs Stop-List (`catalog_stoplist_set`) & Cloud Limits
- **Creating a new catalog item (`catalog_item_upsert_draft` without `itemId`, `R1`)**:
  - Creates the item **hidden from guests (`published: false`)** so the owner can review and publish it in the admin app.
  - **Cloud boundary**: Creating a brand-new catalog item without `itemId` is supported on international AWS brands (`501 create_unsupported_cloud` on `cenaly.ru`). Updating an existing item (`itemId` provided: `"name"`, `"description"`, `"price"`, translations) and toggling `catalog_stoplist_set` work on **both** AWS and `cenaly.ru`.
- **Putting an item on the stop-list (`catalog_stoplist_set`, `R1`)**:
  - Temporarily marks an item unavailable ("86") at one location (`scope: "location"`, default) or across all locations (`scope: "all"`), with an optional automatic return timestamp (`until: "2026-11-28T20:00:00Z"`).

### C. PII Gating, Staff Permissions & Raw Storage (`data`) Safety
- **Guest & Customer Contacts (`piiGated: true`)**:
  - In `orders_list`, `orders_get` (`includePii: true`), `reservations_list`, `appointments_list`, `customers_search`, and `customers_get`, guest phone numbers and emails are returned only to the account owner or staff with the `"contacts-list"` right at that location (otherwise masked). Closed medical notes in clinic cards are never returned.
- **HR & Payroll Isolation (`R3` Forbidden)**:
  - `staff_list`, `staff_roles_list`, and `staff_timesheet_summary` return employee names, roles, active status, shift counts, and hours — **never** pay rates, payroll slips, identity document scans, or PIN codes.
- **Raw S3 Data Tools (`list_files`, `read_file`, `write_file`, `delete_file`, `write_signal`)**:
  - Prefer dedicated domain tools over raw `"data"` tools whenever a domain tool exists.
  - System and secret paths (`ai/*`, `mcp-keys.json`, `security.json`, `locations/*/sip.json`, `locations/*/*-tokens.json`, `locations/*/integrations/*`, `staff/*`, `consents/*`, `pos-audit/*`, `crm/ai-applies.json`, `mcp-confirm/*`, `*.db`, `*.sqlite*`, and PII vault keys) are strictly blocked at the dispatcher (`403 owner_secret`) and filtered out of `list_files`.
  - Canonical event-sourced aggregate files cannot be overwritten with `write_file` — use domain tools or `write_signal` (`R2` delete — always confirm with the user first).

---

## 2. Exact Call Chains by Workflow

### Workflow 1: Owner's Morning Brief — Revenue, POS Risk Alerts & Telephony Dashboard
1. Call `list_locations` (or read `cenaly://account/vertical-profile`) to get accessible `locationIds`, timezones, and currencies.
2. **Revenue Summary (`analytics_revenue_summary`, `R0`)**:
   - Call `analytics_revenue_summary` with `{ from: "YYYY-MM-DD", to: "YYYY-MM-DD", locationIds?: [...], granularity: "day" | "hour" | "week" | "month", groupBy?: "locationId" | "orderType" | "channel" | "staffSub", comparePrevious: true, tz?: "Asia/Tbilisi" }`.
   - Returns gross revenue, net of refunds, refund totals, order count, average order value, time buckets, and period-over-period delta.
3. **Cash-Desk & Operational Risk Signals (`analytics_risk_alerts`, `R0`)**:
   - Call `analytics_risk_alerts` with `{ locationId?, severity?: "high" | "medium", limit: 50 }` to inspect void series, discount sprees, cash discrepancies, inventory variance, purchase price spikes, and drawer-over-limit alerts.
4. **Phone-in-Money & Saved Dashboards (`dashboards_summary`, `R0`)**:
   - Call `dashboards_summary` with `{ from: "YYYY-MM-DD", to: "YYYY-MM-DD", locationIds?: [...], comparePrevious: true, includeDashboardsList: true }`.
   - If the user wants detailed call logs, recordings, or SIP settings, call `list_mcp_endpoints` (`{}`) to check the `/pbx-api/mcp` server URL and enabled locations.

### Workflow 2: Catalog Inspection, Price/Text Edits & Stop-List ("86")
1. **Browse Categories & Search Items**:
   - Call `catalog_categories_list` with `{ locationId, includeHidden?: false }` to inspect the category tree (`"id"`, `"name"`, `parentId`, item count).
   - Call `catalog_items_search` with `{ locationId, q?: "...", categoryId?: "...", includeSubtree?: true, status?: "active" | "paused" | "archived" | "hidden" | "all", limit: 50, cursor? }`.
   - Call `catalog_item_get` with `{ locationId, itemId: "..." }` (or `{ locationId, barcode: "..." }`) for the full item card, per-location prices, variants/options, duration, and current stop-list status.
2. **Put an Item on or off the Stop-List (`catalog_stoplist_set`, `R1`)**:
   - Confirm with the user, then call `catalog_stoplist_set` with `{ locationId, itemId, stoplist: true | false, until?: "2026-11-28T23:00:00Z", scope?: "location" | "all" }`.
3. **Create a Draft Item or Update an Existing Item (`catalog_item_upsert_draft`, `R1`)**:
   - Confirm parameters with the user, then call `catalog_item_upsert_draft`:
     - Update existing: `{ locationId, itemId: "...", price?: 24.50, name?: "...", description?: "...", nameTranslations?: { ... } }`.
     - Create new hidden draft (AWS only): `{ locationId, categoryId: "...", name: "...", price: 24.50, itemType: "product" | "dish" | "service", sku?: "...", durationMinutes?: 60 }`.

### Workflow 3: Live & Historical Orders (`orders_list` → `orders_get`)
1. **Live Orders Feed (Last 24h)**:
   - Call `orders_list` with `{ mode: "live", locationIds?: ["loc_..."], status?: ["new", "preparing", "ready"], limit: 50 }`.
2. **Historical Orders Search**:
   - Call `orders_list` with `{ mode: "history", locationIds?: ["loc_..."], from: "YYYY-MM-DD", to: "YYYY-MM-DD", timeField?: "createdAt" | "placedAt", status?: [...], phone?: "...", limit: 100, cursor? }`.
3. **Inspect Single Order**:
   - Call `orders_get` with `{ locationId, orderId: "...", includePii?: false }` (set `includePii: true` only when the user needs guest contact details and has the `"contacts-list"` right).

### Workflow 4: Warehouse Stock Levels, Below-Minimum Alerts & Inventory Documents
1. **Check Stock & Below-Minimum Alerts (`inventory_stock_list`, `R0`)**:
   - Call `inventory_stock_list` with `{ locationId, onlyBelowMin: true, limit: 100 }` to find items needing urgent restock or stop-listing.
   - Call `inventory_stock_list` with `{ locationId, search?: "...", onlyNonZero?: true, includeCells?: true, limit: 100, offset?: 0 }` for general stock quantities and unit purchase costs.
2. **Inspect Warehouse Documents (`inventory_docs_list` → `inventory_docs_get`, `R0`)**:
   - Call `inventory_docs_list` with `{ locationId, month: "YYYY-MM", type?: "receipt" | "writeoff" | "stocktake" | "production" | "transfer" | "return", supplierId?, limit: 50, cursor? }`.
   - Call `inventory_docs_get` with `{ locationId, month: "YYYY-MM", docId: "..." }` to inspect all line items, quantities, prices, and storage cells.
3. **Cross-Check with Accounting Book Inventory**:
   - If the account uses Cenaly Books (`books_entities`), call `books_stock_recon` with `{ entityId, view: "check", location: locationId }` to verify warehouse valuation against the accounting ledger.

### Workflow 5: Customers, Reservations, Service Appointments, Staff & Vertical Summaries
1. **Customer / Guest / Patient Lookup (`customers_search` → `customers_get`, `R0` `piiGated`)**:
   - `customers_search` with `{ locationId, query?: "...", phone?: "...", email?: "...", limit: 20 }`.
   - `customers_get` with `{ locationId, id: "...", source?: "cdp" | "guest" | "patient", includeRecentOrders: true }`.
2. **Table / Room Reservations (`reservations_list`, `R0`)**:
   - `reservations_list` with `{ locationId, kind: "auto" | "table" | "room", from: "YYYY-MM-DD", to: "YYYY-MM-DD", status? }`.
3. **Service & Specialist Appointments (`appointments_list`, `R0`)**:
   - `appointments_list` with `{ locationId, from: "YYYY-MM-DD", to: "YYYY-MM-DD", resourceId?, serviceItemId?, status? }`.
4. **Staff Roster, Roles & Timesheet Summary (`staff_*`, `R0`)**:
   - `staff_list` with `{ locationId?, roleId?, activeOnly: true }`.
   - `staff_roles_list` with `{}`.
   - `staff_timesheet_summary` with `{ month: "YYYY-MM", locationId?, employeeSub? }` (planned vs actual shifts, hours, open shifts, pending clock reviews, declared cash tips).
5. **Specialized Vertical Summaries (`vertical_summary`, `R0`)**:
   - `vertical_summary` with `{ locationId, vertical?: "hotel" | "school" | "pickup_point", from?: "YYYY-MM-DD", to?: "YYYY-MM-DD" }`:
     - `"hotel"`: rooms, arrivals, departures, occupancy, folio summary.
     - `"school"`: groups, student attendance, family tuition debts, applications.
     - `"pickup_point"`: parcels in storage, overdue parcels, COD cash collected, cell occupancy.

### Workflow 6: Raw S3 Storage & Event-Sourced Signals (`resolve_domain`, `list_files`, `read_file`, `write_file`, `delete_file`, `write_signal`)
Use only when no high-level domain tool covers the configuration file:
1. Call `resolve_domain` with `{ domain: "MYSTORE" }` to resolve `locationId` and `ownerUserId`.
2. Call `list_files` with `{ domain: "MYSTORE", path?: "..." }` and `read_file` with `{ domain: "MYSTORE", path: "...", offset?: 0, maxChars?: 60000 }`.
3. For direct non-canonical JSON settings (`R2` delete — ask user first): `write_file` (`{ domain, path, content }`) or `delete_file` (`{ domain, path }`). For event-sourced domain deltas (`R2` delete — ask user first): `write_signal` (`{ domain, suffix, action: "create" | "update" | "delete", payload }`).

*(Note on Brand Partner Program Root Tools: `partner_candidates_list`, `partner_candidates_search`, `partner_candidates_get`, `partner_candidate_tag`, `partner_candidate_add_note`, `partner_candidate_trash`, and `partner_candidate_restore` are `rootOnly: true` tools visible exclusively to the verified root administrator of a brand's partner program.)*
