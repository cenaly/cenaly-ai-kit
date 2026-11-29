#!/usr/bin/env node
// ai-kit/scripts/generate-schemas.mjs — deterministic generator of ai-kit/schemas/* from the production MCP registry.
//
//   node ai-kit/scripts/generate-schemas.mjs           # (re)write schemas/{tools-manifest.json,domain-model.md,error-codes.md}
//                                                      # and, in the monorepo, the help article landing/src/docs/ai-mcp-catalog.md (+ en)
//   node ai-kit/scripts/generate-schemas.mjs --check   # drift guard: exit 1 if any file differs from what the code produces
//
// The source of truth is the Cenaly account MCP server itself: the same registry that answers `tools/list` on
// `/llm/mcp/account` (tool names, descriptions, input schemas, risk metadata, annotations), its MCP Resources and
// Prompts, the closed dictionaries of the metadata contract, the dispatcher/confirmation error tables and the list of
// tools the public sandbox simulates. Nothing is typed by hand into the manifest, so the published kit cannot drift
// from what the server really exposes.
//
// Runs only inside the Cenaly monorepo (it loads the server code with tsx). In the public mirror
// (github.com/cenaly/cenaly-ai-kit) the generated files are already committed — there is nothing to regenerate.
//
// Output is byte-stable: no timestamps, no commit ids, fixed key and row order (domains in contract order, then name).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(KIT, '..');
const SERVER = join(ROOT, 'lambdas', 'rest-api-handler');
const CHECK = process.argv.includes('--check');

const MANIFEST_VERSION = 1;
const MCP_PROTOCOL = '2025-06-18';

// ── Human descriptions of the closed dictionaries. A value the code adds without a description here fails generation. ──
const DOMAIN_DOC = {
  account: 'Locations of the account and the list of MCP endpoints (incl. the optional telephony server).',
  accounting: 'Cenaly Books v2: legal entities, books (mgmt/statutory/tax/ifrs), chart of accounts, postings, book bank, primary documents, cash orders, tax worksheets, forms, month-end close, reconciliations.',
  management: 'Management accounting: P&L/cash-flow articles and cost centres, projects, budgets, plan-vs-actual, bridge between books.',
  bank: 'Counterparties → Bank: bank accounts and statements of a location, operation search, linking payments to documents, bank sync (Russia).',
  crm: 'CRM: counterparties, contracts, B2B documents (quotes, invoices, acts), settlements and reconciliation acts, deals, activities, refund letters.',
  documents: 'Documents section: file storage, document templates and instances, rich texts/spreadsheets, legal documents of the site, version history.',
  tasks: 'Team task board, recurring templates and checklists, approvals, internal work chat.',
  mail: 'Corporate and connected mailboxes: read, move, mark read, send.',
  kb: 'AI knowledge base: collections, documents, notes, search and answers.',
  site: 'Storefront of a location, Static Website Builder, "My Site" widgets, trigger campaigns, blog, reviews.',
  ops: 'Daily operations: catalog and stop-list, orders, revenue and risk analytics, stock, customers, reservations and appointments, staff, vertical summaries.',
  data: 'Raw access to account storage files and signals (secret and system keys are always refused).',
  partners: 'Brand partner programme — visible only to the programme root.',
};
const RISK_DOC = {
  R0: 'Read-only: queries, searches, reports, previews. Allowed in `account:read` sessions.',
  R1: 'Reversible write or draft (tasks, drafts, notes, stop-list) or a paid AI call. Refused in `account:read`.',
  R2: 'Money, outbound, destructive, publishing or period-close effect. Refused in `account:read`; ask the user first.',
};
const RISK_WHY_DOC = {
  money: 'posts money or ledger entries, issues financial documents',
  outbound: 'sends something outside (mail, visitor triggers, external fetch)',
  delete: 'irreversible delete, trash or file overwrite',
  filing: 'filing to an authority (reserved, not exposed)',
  fiscal: 'fiscal / cash-register operation (reserved, not exposed)',
  'period-close': 'closes, locks or reopens an accounting period',
  'staff-rights': 'roles, logins, rights, payroll (reserved, read-only today)',
  publish: 'publishes a site, changes a domain or a storefront template',
  integration: 'external synchronisation or connector management',
  billing: 'spends the AI balance of the account',
  mass: 'bulk operation above the threshold',
};
const CONFIRM_DOC = {
  none: 'No confirmation step; runs with the rights of the token.',
  hint: 'Runs with the rights of the token; the description asks the agent to get the user’s explicit consent first (`destructiveHint`).',
  token_optional: 'Has a paired preview that returns a `confirmToken`; without a token the call runs directly, a passed token is verified strictly.',
  token_required: 'Mandatory two-step flow: preview (`dryRun: true` or `*_preview`) → `confirmToken` → call. Without a token: `409 confirm_token_required`.',
};
const SCOPE_DOC = {
  account: 'Read and write within the rights of the signed-in user (owner or staff role).',
  'account:read': 'Read-only: only R0 tools are listed; every R1/R2 call is refused at the dispatcher with `403 scope_read_only`.',
};
const CLOUD_DOC = { aws: 'international brands (AWS contour)', yc: 'Russian contour (Yandex Cloud, `cenaly.ru`)' };
const SANDBOX_EFFECT_DOC = {
  read: 'answers from the demo business',
  session: 'changes the demo data of your sandbox session only (reset hourly and on reconnect; nothing leaves the sandbox)',
};

// Service error codes the kit texts rely on (beyond the dispatcher and confirmation tables, which come from code).
// Every entry must literally exist in the server code, and every `<status> <code>` the kit mentions must be listed.
const SERVICE_ERRORS = {
  owner_secret: { status: 403, what: 'The storage key is a secret, HR/payroll or system file of the account.', recover: 'Do not retry and do not look for another path to it; tell the user the file is protected and is managed only in the admin app.' },
  ai_consent_required: { status: 403, what: 'The brand requires the owner’s written AI consent (e.g. cenaly.ge) and it is not on file.', recover: 'Stop the AI feature and ask the account owner to sign the AI consent in the admin settings, then retry.' },
  capability_not_in_pack: { status: 404, what: 'The tax mechanism or form is not part of the country pack / tax regime of this legal entity.', recover: 'Do not retry with other ids; tell the user this mechanism does not apply to the entity’s jurisdiction or regime.' },
  website_builder_aws_only: { status: 501, what: 'Static Website Builder is not available in this cloud contour.', recover: 'Use the built-in storefront tools (`get_site_settings` / `update_site_settings`) instead.' },
  create_unsupported_cloud: { status: 501, what: 'Creating a new catalog item is not supported in this cloud contour.', recover: 'Update existing items (pass `itemId`) or ask the user to create the item in the admin app.' },
  trigger_active: { status: 409, what: 'The trigger campaign is running; drafts cannot overwrite an active trigger.', recover: 'Pause it with `triggers_toggle` (after the user agrees), then save the draft.' },
  stale_revision: { status: 409, what: 'The record changed since you read it (optimistic concurrency).', recover: 'Re-read the record, merge the user’s change into the fresh version and save with the new revision.' },
  stale: { status: 409, what: 'The read model behind a paginated list was rebuilt between pages.', recover: 'Restart the pagination without `cursor`.' },
  projects_stale: { status: 409, what: 'The project directory changed since your read (`baseRev`).', recover: 'Re-read `books_mgmt_projects_list`, merge, and retry with the fresh revision.' },
  post_already_published: { status: 409, what: 'The blog post is already published; only drafts can be edited here.', recover: 'Create a new draft instead; publication happens in the admin app.' },
  duplicate_tax_id: { status: 409, what: 'Another counterparty card already uses this tax id.', recover: 'Find that card with `crm_find_counterparties` and work with it instead of creating a duplicate.' },
  deal_conflict: { status: 409, what: 'The deal changed since your read (`baseRev`); the response carries the current state.', recover: 'Show the user the current deal, re-apply the change on top of it and retry with its revision.' },
  cash_orders_unsupported: { status: 409, what: 'The chart of accounts of this book has no cash sub-accounts.', recover: 'Use the expense journal or manual adjustments; ask the accountant to set up cash accounts.' },
  bridge_no_mapping: { status: 409, what: 'The mapping between the two books of the bridge is not configured.', recover: 'Tell the user the bridge must be configured in the admin app first.' },
  decision_v2_disabled: { status: null, what: 'Bank decisions v2 are switched off for this entity (`gate` field of the preview).', recover: 'Fall back to the v1 flow `books_bank_decide`.' },
  not_in_sandbox: { status: null, what: 'Sandbox only: a real read-only tool that has no demo data.', recover: 'Connect a real account at `/llm/mcp/account` to use it.' },
  sandbox_store_unavailable: { status: 503, what: 'Sandbox only: the session copy of the demo data could not be loaded or saved; the change was not applied.', recover: 'Retry in a moment.' },
  rate_limited: { status: 429, what: 'Sandbox only: too many requests from this session or address.', recover: 'Wait for `Retry-After` (about two minutes) and continue.' },
};
// Where service error literals are searched (tracked files only, tests excluded).
const ERROR_SOURCE_PATHSPECS = [
  ':(glob)lambdas/rest-api-handler/src/**/*.ts',
  ':(glob)lambdas/*-go/**/*.go',
  ':(glob)lambdas/shared/**/*.go',
  ':(exclude,glob)**/*_test.go',
  ':(exclude,glob)**/*.test.ts',
  ':(exclude,glob)**/__tests__/**',
  ':(exclude,glob)**/node_modules/**',
  ':(exclude,glob)**/dist/**',
];

// ── helpers ──────────────────────────────────────────────────────────────────
function fail(msg) {
  console.error(`generate-schemas: ${msg}`);
  process.exit(2);
}
const md = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const code = (s) => '`' + s + '`';
function table(head, rows) {
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(md).join(' | ')} |`)].join('\n');
}
function requireDocs(kind, values, doc) {
  const missing = values.filter((v) => !(v in doc));
  if (missing.length) fail(`no description for ${kind}: ${missing.join(', ')} — add it to generate-schemas.mjs`);
}

function findTsx() {
  for (const p of [join(ROOT, 'node_modules', '.bin', 'tsx'), join(SERVER, 'node_modules', '.bin', 'tsx')]) if (existsSync(p)) return p;
  fail('tsx not found (expected node_modules/.bin/tsx of the monorepo)');
}

function loadSnapshot() {
  if (!existsSync(join(SERVER, 'src', 'llm.ts'))) {
    fail('this is not the Cenaly monorepo — schemas are generated there and committed; nothing to regenerate in the mirror');
  }
  const dir = mkdtempSync(join(tmpdir(), 'ai-kit-schemas-'));
  const out = join(dir, 'catalog.json');
  try {
    execFileSync(findTsx(), [join(KIT, 'scripts', 'lib', 'export-catalog.ts'), out], {
      cwd: SERVER,
      // Fixed environment: the registry must not depend on the caller's brand/region variables.
      env: { PATH: process.env.PATH || '/usr/bin:/bin', HOME: process.env.HOME || dir, TZ: 'UTC', LANG: 'C.UTF-8' },
      stdio: ['ignore', 'ignore', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
    return JSON.parse(readFileSync(out, 'utf8'));
  } catch (e) {
    fail(`registry export failed: ${e.stderr ? String(e.stderr).slice(-2000) : e.message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Kit texts (README, skills, evals) — scanned for `<status> <code>` mentions.
export function kitTextFiles(kit = KIT) {
  const files = [join(kit, 'README.md'), join(kit, 'evals', 'scenarios.yaml')];
  for (const d of readdirSync(join(kit, 'skills')).sort()) files.push(join(kit, 'skills', d, 'SKILL.md'));
  return files.filter((f) => existsSync(f));
}
export function mentionedErrorCodes(texts, known) {
  const out = new Map();
  for (const t of texts) {
    for (const m of t.matchAll(/\b([45]\d\d) `?([a-z][a-z0-9_]{2,})`?/g)) {
      const [, status, c] = m;
      if (!c.includes('_') && !known.has(c)) continue; // plain words ("403 on listing")
      if (!out.has(c)) out.set(c, new Set());
      out.get(c).add(Number(status));
    }
  }
  return out;
}

function codeExistsInServer(c) {
  // snake_case codes are distinctive — a whole-word match is enough; a plain word must appear as a string literal.
  const pattern = c.includes('_') ? ['-w', '-e', c] : ['-e', `'${c}'`, '-e', `"${c}"`];
  try {
    execFileSync('git', ['grep', '-q', '-F', ...pattern, '--', ...ERROR_SOURCE_PATHSPECS], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// ── builders ─────────────────────────────────────────────────────────────────
function sortTools(snap) {
  const order = new Map(snap.dictionaries.domains.map((d, i) => [d, i]));
  for (const t of snap.tools) if (!order.has(t.meta.domain)) fail(`tool ${t.name}: unknown domain ${t.meta.domain}`);
  return [...snap.tools].sort((a, b) => order.get(a.meta.domain) - order.get(b.meta.domain) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function buildManifest(snap, tools) {
  const D = snap.dictionaries;
  const sandbox = snap.sandbox.tools;
  const count = (key) => Object.fromEntries(D[key === 'domain' ? 'domains' : 'riskClasses'].map((v) => [v, tools.filter((t) => t.meta[key] === v).length]));
  const entry = (t) => {
    const m = t.meta;
    const e = { name: t.name, title: m.annotations.title, domain: m.domain, risk: m.risk };
    if (m.riskWhy) e.riskWhy = m.riskWhy;
    e.confirmMode = m.confirmMode;
    if (m.confirmRequiredWhen) e.confirmRequiredWhen = m.confirmRequiredWhen;
    e.rights = m.rights;
    e.verticals = m.verticals;
    e.clouds = m.clouds ?? D.clouds;
    if (m.rootOnly) e.rootOnly = true;
    if (m.requiresAiConsent) e.requiresAiConsent = true;
    if (m.piiGated) e.piiGated = true;
    e.annotations = {
      readOnlyHint: m.annotations.readOnlyHint,
      destructiveHint: m.annotations.destructiveHint,
      idempotentHint: m.annotations.idempotentHint ?? false,
      openWorldHint: m.annotations.openWorldHint,
    };
    e.sandbox = t.name in sandbox ? sandbox[t.name] : m.rootOnly ? 'hidden' : m.risk === 'R0' ? 'not_in_sandbox' : 'preview';
    e.description = t.description;
    e.inputSchema = t.inputSchema;
    return e;
  };
  return {
    manifestVersion: MANIFEST_VERSION,
    server: 'cenaly-account-mcp',
    protocolVersion: MCP_PROTOCOL,
    generatedBy: 'scripts/generate-schemas.mjs — do not edit by hand',
    counts: { tools: tools.length, byRisk: count('risk'), byDomain: count('domain'), sandboxSimulated: tools.filter((t) => t.name in sandbox).length },
    dictionaries: D,
    sandboxAboutUri: snap.sandbox.aboutUri,
    sandboxEffects: { read: SANDBOX_EFFECT_DOC.read, session: SANDBOX_EFFECT_DOC.session, preview: 'write tool without simulation: returns a dryRun preview, nothing changes', not_in_sandbox: 'read-only tool without demo data: returns not_in_sandbox', hidden: 'not listed in the sandbox' },
    tools: tools.map(entry),
    resources: [...snap.resources].sort((a, b) => (a.uri < b.uri ? -1 : 1)).map((r) => ({ uri: r.uri, name: r.name, title: r.title, mimeType: r.mimeType, description: r.description })),
    prompts: [...snap.prompts].sort((a, b) => (a.name < b.name ? -1 : 1)).map((p) => ({ name: p.name, title: p.title, description: p.description, arguments: (p.arguments || []).map((a) => ({ name: a.name, description: a.description, required: !!a.required })) })),
  };
}

function idParams(tools) {
  const use = new Map();
  for (const t of tools) {
    const props = (t.inputSchema && t.inputSchema.properties) || {};
    const req = new Set(t.inputSchema && Array.isArray(t.inputSchema.required) ? t.inputSchema.required : []);
    for (const p of Object.keys(props)) {
      if (!(/^[a-z][A-Za-z]*Id$/.test(p) || p === 'book' || p === 'domain')) continue;
      if (!use.has(p)) use.set(p, { required: [], optional: [] });
      use.get(p)[req.has(p) ? 'required' : 'optional'].push(t.name);
    }
  }
  return [...use.entries()].filter(([, u]) => u.required.length + u.optional.length >= 3).sort((a, b) => b[1].required.length + b[1].optional.length - (a[1].required.length + a[1].optional.length) || (a[0] < b[0] ? -1 : 1));
}

function buildDomainModel(snap, tools) {
  const D = snap.dictionaries;
  requireDocs('domain', D.domains, DOMAIN_DOC);
  requireDocs('risk class', D.riskClasses, RISK_DOC);
  requireDocs('riskWhy', D.riskWhy, RISK_WHY_DOC);
  requireDocs('confirm mode', D.confirmModes, CONFIRM_DOC);
  requireDocs('auth scope', D.authScopes, SCOPE_DOC);
  requireDocs('cloud', D.clouds, CLOUD_DOC);
  requireDocs('sandbox effect', [...new Set(Object.values(snap.sandbox.tools))], SANDBOX_EFFECT_DOC);
  const byDomain = (d) => tools.filter((t) => t.meta.domain === d);
  const riskCount = (list, r) => list.filter((t) => t.meta.risk === r).length;
  const L = [];
  L.push('# Cenaly account MCP — domain model', '');
  L.push('> Generated by `scripts/generate-schemas.mjs` from the production MCP registry — do not edit by hand.', `> Machine-readable twin: [\`tools-manifest.json\`](tools-manifest.json). Protocol: MCP \`${MCP_PROTOCOL}\`.`, '');
  L.push('## How the objects connect', '');
  L.push('```text');
  L.push('Account (the signed-in owner, or a staff member working in the owner’s account)');
  L.push(' ├── Location  locationId · public `domain` code — vertical (businessType) and terminology slots');
  L.push(' │    ├── ops: catalog items · stop-list · orders · stock · customers · reservations / appointments · staff');
  L.push(' │    ├── site: storefront · widgets · triggers · blog · reviews');
  L.push(' │    ├── tasks: task board (taskId) · templates · checklists · work chat');
  L.push(' │    ├── CRM: counterparties (counterpartyId) · contracts · B2B documents (docId) · deals · refunds');
  L.push(' │    ├── Counterparties → Bank: bank accounts · statements · operations ↔ CRM documents');
  L.push(' │    └── Documents: files (fileId) · templates · instances · rich texts · legal documents of the site');
  L.push(' ├── Mailboxes (mailboxId) · knowledge-base collections');
  L.push(' └── Legal entity (entityId)');
  L.push('      └── Book (book = mgmt | statutory | tax | ifrs) — chart, postings, book bank, close, reports');
  L.push('           └── management layer: articles · cost centres · projects (projectId) · budgets · bridge');
  L.push('```', '');
  L.push('Two different "bank" contours exist on purpose: **Counterparties → Bank** (`bank_*`, addressed by `locationId`) links payments to CRM documents; the **book bank** (`books_bank_*`, addressed by `entityId` + `book`) turns statement lines into accounting postings.', '');

  L.push('## Domains', '');
  L.push(table(['Domain', 'What it covers', 'Tools', 'R0 / R1 / R2'], D.domains.map((d) => {
    const list = byDomain(d);
    return [code(d), DOMAIN_DOC[d], String(list.length), `${riskCount(list, 'R0')} / ${riskCount(list, 'R1')} / ${riskCount(list, 'R2')}`];
  })));
  L.push('', `Total: **${tools.length} tools** — R0 ${riskCount(tools, 'R0')}, R1 ${riskCount(tools, 'R1')}, R2 ${riskCount(tools, 'R2')}.`, '');

  L.push('## Identifiers', '', 'Parameters that address objects, and how many tools take them (from the input schemas):', '');
  L.push(table(['Parameter', 'Required in', 'Optional in'], idParams(tools).map(([p, u]) => [code(p), String(u.required.length), String(u.optional.length)])));
  L.push('');

  L.push('## Risk classes, reasons and confirmations', '');
  L.push(table(['Class', 'Meaning', 'Tools'], D.riskClasses.map((r) => [code(r), RISK_DOC[r], String(riskCount(tools, r))])), '');
  L.push(table(['riskWhy', 'Meaning', 'Tools'], D.riskWhy.map((w) => {
    const list = tools.filter((t) => t.meta.riskWhy === w).map((t) => code(t.name));
    return [code(w), RISK_WHY_DOC[w], list.length ? list.join(', ') : '—'];
  })), '');
  L.push(table(['confirmMode', 'Behaviour', 'Tools'], D.confirmModes.map((c) => {
    const list = tools.filter((t) => t.meta.confirmMode === c);
    return [code(c), CONFIRM_DOC[c], c === 'none' ? String(list.length) : list.map((t) => code(t.name) + (t.meta.confirmRequiredWhen ? ` (when ${t.meta.confirmRequiredWhen})` : '')).join(', ')];
  })), '');
  L.push(`Confirmation tokens: \`${snap.confirm.prefix}.*\` (generic, valid ${snap.confirm.ttlShortSec / 60}–${snap.confirm.ttlLongSec / 60} min, single use, bound to the account, user, tool, exact arguments and server state) and \`rfc1.*\` (refund letters, issued by \`refund_parse\`).`, '');

  L.push('## Sessions and contours', '');
  L.push(table(['Scope', 'Meaning'], D.authScopes.map((s) => [code(s), SCOPE_DOC[s]])), '');
  const restricted = tools.filter((t) => t.meta.clouds && t.meta.clouds.length < D.clouds.length);
  L.push(table(['Cloud', 'Meaning', 'Tools available only here'], D.clouds.map((c) => [code(c), CLOUD_DOC[c], restricted.filter((t) => t.meta.clouds.includes(c)).map((t) => code(t.name)).join(', ') || '—'])), '');
  const flag = (k, title) => {
    const list = tools.filter((t) => t.meta[k]).map((t) => code(t.name));
    L.push(`- **${title}** (${list.length}): ${list.join(', ') || '—'}`);
  };
  flag('rootOnly', 'Partner-programme root only');
  flag('requiresAiConsent', 'Need the owner’s AI consent where the brand requires it');
  flag('piiGated', 'Handle personal data (PII filter applies)');
  L.push('');

  L.push('## Verticals and terminology', '');
  L.push(`Cenaly serves ${D.businessTypes.length} business types. Never assume a restaurant: read \`cenaly://account/vertical-profile\` and use the terminology slots of each location. (\`${snap.verticals.defaultBusinessType}\` is only the fallback for legacy data without a type.)`, '');
  const slots = ['item', 'catalog', 'place', 'placeGroup', 'guest', 'provider', 'visit'];
  L.push(table(['businessType', ...slots, 'Appointments'], D.businessTypes.map((b) => {
    const p = snap.verticals.profiles[b];
    if (!p) fail(`vertical profile mirror has no ${b}`);
    return [code(b), ...slots.map((s) => p.terms[s] ?? '—'), snap.verticals.appointmentBooking.includes(b) ? 'yes' : '—'];
  })), '');
  L.push(table(['Terms preset', 'For', 'Overrides'], Object.keys(snap.verticals.termsPresets).sort().map((k) => {
    const p = snap.verticals.termsPresets[k];
    return [code(k), p.verticals.map(code).join(', '), Object.entries(p.terms).map(([s, v]) => `${s}=${v}`).join(', ')];
  })), '');

  L.push('## MCP Resources', '');
  L.push(table(['URI', 'Title', 'MIME'], [...snap.resources].sort((a, b) => (a.uri < b.uri ? -1 : 1)).map((r) => [code(r.uri), r.title, r.mimeType])), '');
  L.push('## MCP Prompts', '');
  L.push(table(['Prompt', 'Title', 'Arguments (* required)'], [...snap.prompts].sort((a, b) => (a.name < b.name ? -1 : 1)).map((p) => [code(p.name), p.title, (p.arguments || []).map((a) => a.name + (a.required ? '*' : '')).join(', ') || '—'])), '');

  L.push('## Public sandbox coverage', '');
  L.push(`The sandbox (\`/llm/mcp/sandbox\`, no sign-in) lists and simulates ${Object.keys(snap.sandbox.tools).length} tools on a demo business; see \`${snap.sandbox.aboutUri}\` there.`, '');
  for (const eff of Object.keys(SANDBOX_EFFECT_DOC)) {
    const list = tools.filter((t) => snap.sandbox.tools[t.name] === eff).map((t) => code(t.name));
    L.push(`- **${eff}** — ${SANDBOX_EFFECT_DOC[eff]} (${list.length}): ${list.join(', ') || '—'}`);
  }
  L.push('- Any other write tool returns a `dryRun` preview ("nothing changed"); any other read tool returns `not_in_sandbox`.', '');
  return L.join('\n');
}

function buildErrorCodes(snap, kitTexts) {
  const gate = snap.gateErrors;
  const conf = snap.confirm;
  const known = new Set([...Object.keys(gate), ...Object.keys(conf.errorStatus), ...Object.keys(SERVICE_ERRORS)]);
  const mentioned = mentionedErrorCodes(kitTexts, known);
  for (const [c, statuses] of mentioned) {
    if (!known.has(c)) fail(`the kit mentions error ${[...statuses].join('/')} ${c}, but it is not documented — add it to SERVICE_ERRORS`);
    const want = c in gate ? Number(gate[c].slice(0, 3)) : c in conf.errorStatus ? conf.errorStatus[c] : SERVICE_ERRORS[c].status;
    for (const s of statuses) if (s !== want) fail(`the kit says ${s} ${c}, the code says ${want}`);
  }
  for (const c of Object.keys(SERVICE_ERRORS)) if (!codeExistsInServer(c)) fail(`error code ${c} is documented but not found in the server code`);

  const L = [];
  L.push('# Cenaly account MCP — error codes', '');
  L.push('> Generated by `scripts/generate-schemas.mjs` — do not edit by hand. Dispatcher and confirmation tables come straight from the server code; every service code below exists in it.', '');
  L.push('Tool errors come back as a tool result with `isError: true` and a text that starts with `"<HTTP status> <code>: <hint>"`. Protocol errors (unknown tool, bad arguments) are JSON-RPC errors (`-32602`). Read the code, follow the recovery action, and never work around a refusal by another path.', '');
  L.push('## Dispatcher gate (before the tool runs)', '');
  L.push(table(['Status', 'Code', 'Message'], Object.keys(gate).sort().map((c) => [gate[c].slice(0, 3), code(c), gate[c].replace(/^\d{3} [a-z_]+: /, '')])), '');
  L.push('## Two-step confirmations (`confirmToken`)', '');
  L.push(table(['Status', 'Code', 'What to do'], Object.keys(conf.errorStatus).sort().map((c) => [String(conf.errorStatus[c]), code(c), conf.errorHint[c]])), '');
  L.push('## Service errors the skills rely on', '');
  L.push(table(['Status', 'Code', 'Meaning', 'What to do'], Object.keys(SERVICE_ERRORS).sort().map((c) => {
    const e = SERVICE_ERRORS[c];
    return [e.status ? String(e.status) : '—', code(c), e.what, e.recover];
  })), '');
  L.push('`—` in the status column: the code arrives as a field of a successful response, not as an HTTP error.', '');
  return L.join('\n');
}

// ── public docs catalog (landing/src/docs/ai-mcp-catalog.md + translations/ai-mcp-catalog-en.md) ──
// Same snapshot as the kit schemas, rendered as a help-centre article. Only in the monorepo (the mirror has no landing/).
const DOCS_DIR = join(ROOT, 'landing', 'src', 'docs');
const DOCS_CATALOG = { ru: 'ai-mcp-catalog.md', en: join('translations', 'ai-mcp-catalog-en.md') };
const DOCS_DOMAIN_TITLE = {
  ru: { account: 'Аккаунт и точки', accounting: 'Бухгалтерия (Cenaly Books v2)', management: 'Управленческий учёт', bank: 'Контрагенты → Банк', crm: 'CRM и B2B-документы', documents: 'Документы', tasks: 'Задачи команды и рабочий чат', mail: 'Почта', kb: 'База знаний', site: 'Витрина, сайт и маркетинг', ops: 'Операционка', data: 'Данные хранилища', partners: 'Партнёрская программа (только корень бренда)' },
  en: { account: 'Account and locations', accounting: 'Accounting (Cenaly Books v2)', management: 'Management accounting', bank: 'Counterparties → Bank', crm: 'CRM and B2B documents', documents: 'Documents', tasks: 'Team tasks and work chat', mail: 'Mail', kb: 'Knowledge base', site: 'Storefront, website and marketing', ops: 'Daily operations', data: 'Storage data', partners: 'Partner programme (brand root only)' },
};
const DOCS_TEXT = {
  ru: {
    title: 'Каталог инструментов MCP бизнес-аккаунта Cenaly',
    description: (n, r, p) => `Справочник всех ${n} инструментов, ${r} ресурсов и ${p} промптов сервера /llm/mcp/account, собранный из кода сервера: домен, класс риска R0/R1/R2, режим подтверждения, песочница, облака, вертикали и параметры каждого инструмента`,
    lead: 'Полный список того, что умеет MCP-сервер бизнес-аккаунта `/llm/mcp/account`: каждый инструмент с доменом, классом риска, режимом подтверждения, поведением в песочнице и параметрами. Как подключить свой ИИ — в статье [Ваш ИИ работает с Cenaly](/ru/docs/ai-mcp), готовые сценарии — в [плейбуках](/ru/docs/ai-mcp-playbooks).',
    generated: 'Статья собирается скриптом из кода сервера (тот же реестр, что отвечает на `tools/list`), руками её не правят. Названия и описания инструментов, параметров, ресурсов и промптов — английские, ровно в том виде, в каком их видит модель.',
    summary: 'Сводка по доменам', domain: 'Домен', total: 'Всего', sandboxCol: 'В песочнице',
    legend: 'Как читать каталог', riskH: 'Класс риска', confirmH: 'Подтверждение', sandboxH: 'Песочница',
    risk: { R0: 'только чтение: запросы, поиск, отчёты, предпросмотры; доступно и в режиме «Только чтение» (`account:read`)', R1: 'обратимая запись или черновик (задачи, черновики, заметки, стоп-лист) либо платный вызов ИИ; в режиме `account:read` отклоняется', R2: 'деньги, отправка наружу, удаление, публикация или закрытие периода; в режиме `account:read` отклоняется, перед вызовом ассистент спрашивает вас' },
    confirm: { none: 'без отдельного шага — выполняется с правами токена', hint: 'с правами токена, но описание требует от ассистента сначала получить ваше явное согласие', token_optional: 'есть парный предпросмотр с `confirmToken`; без токена вызов идёт напрямую, переданный токен проверяется строго', token_required: 'обязательные два шага: предпросмотр → `confirmToken` → вызов; без токена — `409 confirm_token_required`' },
    sandbox: { read: 'отвечает данными демо-бизнеса', session: 'меняет демо-данные только вашей сессии песочницы', preview: 'возвращает предпросмотр `dryRun`, ничего не меняет', not_in_sandbox: 'отвечает `not_in_sandbox` — нужен живой аккаунт', hidden: 'в песочнице не показывается' },
    riskWhy: { money: 'деньги', outbound: 'наружу', delete: 'удаление', filing: 'сдача', fiscal: 'касса', 'period-close': 'закрытие периода', 'staff-rights': 'права', publish: 'публикация', integration: 'интеграция', billing: 'расход ИИ', mass: 'массово' },
    rightsNote: 'Права на каждый вызов проверяет сама служба Cenaly — те же, что у вас в админке: сотрудник видит и меняет только то, что разрешено его роли.',
    tool: 'Инструмент', titleCol: 'Назначение', meaning: 'Что значит', typeCol: 'Тип', descCol: 'Описание', riskCol: 'Риск', confirmCol: 'Подтверждение', params: 'Параметры', noParams: 'без параметров', required: 'обязательный',
    when: 'токен нужен, когда', clouds: 'Облачные контуры', verticals: 'Вертикали', allVerticals: 'все', cloudName: { aws: 'международный', yc: '`cenaly.ru`' },
    flags: { rootOnly: 'только корню партнёрской программы', requiresAiConsent: 'требует согласия на ИИ, где его требует бренд (`403 ai_consent_required`)', piiGated: 'персональные данные — по правам роли' },
    resources: 'Ресурсы MCP', prompts: 'Промпты MCP', prompt: 'Промпт', uri: 'URI', name: 'Название', args: 'Аргументы (* — обязательный)',
    related: 'Связанные разделы',
    relatedList: '- [Ваш ИИ работает с Cenaly (MCP + OAuth)](/ru/docs/ai-mcp)\n- [Пошаговое подключение и cenaly-ai-kit](/ru/docs/ai-mcp-connect)\n- [Бухгалтерия, книги и проекты через ИИ](/ru/docs/ai-mcp-accounting)\n- [15 готовых сценариев](/ru/docs/ai-mcp-playbooks)\n- [MCP-сервер своей АТС](/ru/docs/pbx-api-mcp)',
    inArticle: 'В статье',
  },
  en: {
    title: 'Cenaly business account MCP tool catalog',
    description: (n, r, p) => `Reference of all ${n} tools, ${r} resources and ${p} prompts of the /llm/mcp/account server, built from the server code: domain, risk class R0/R1/R2, confirmation mode, sandbox behaviour, cloud contours, verticals and parameters of every tool`,
    lead: 'Everything the business account MCP server `/llm/mcp/account` can do: every tool with its domain, risk class, confirmation mode, sandbox behaviour and parameters. How to connect your own AI — see [Your AI works with Cenaly](/en/docs/ai-mcp); ready-made scenarios — in the [playbooks](/en/docs/ai-mcp-playbooks).',
    generated: 'This article is generated from the server code (the same registry that answers `tools/list`) and is never edited by hand. Tool, parameter, resource and prompt texts are exactly what the model sees.',
    summary: 'Summary by domain', domain: 'Domain', total: 'Total', sandboxCol: 'In the sandbox',
    legend: 'How to read the catalog', riskH: 'Risk class', confirmH: 'Confirmation', sandboxH: 'Sandbox',
    risk: { R0: 'read-only: queries, searches, reports, previews; allowed in the read-only mode (`account:read`)', R1: 'reversible write or draft (tasks, drafts, notes, stop-list) or a paid AI call; refused in `account:read`', R2: 'money, outbound, delete, publishing or period close; refused in `account:read`, the assistant asks you first' },
    confirm: { none: 'no extra step — runs with the rights of the token', hint: 'runs with the rights of the token, but the description tells the assistant to get your explicit consent first', token_optional: 'has a paired preview returning a `confirmToken`; without a token the call runs directly, a passed token is verified strictly', token_required: 'mandatory two steps: preview → `confirmToken` → call; without a token — `409 confirm_token_required`' },
    sandbox: { read: 'answers from the demo business', session: 'changes the demo data of your sandbox session only', preview: 'returns a `dryRun` preview, nothing changes', not_in_sandbox: 'returns `not_in_sandbox` — needs a real account', hidden: 'not listed in the sandbox' },
    riskWhy: { money: 'money', outbound: 'outbound', delete: 'delete', filing: 'filing', fiscal: 'fiscal', 'period-close': 'period close', 'staff-rights': 'staff rights', publish: 'publish', integration: 'integration', billing: 'AI spend', mass: 'bulk' },
    rightsNote: 'Rights for every call are checked by the Cenaly service itself — the same as yours in the admin app: a staff member sees and changes only what their role allows.',
    tool: 'Tool', titleCol: 'Purpose', meaning: 'Meaning', typeCol: 'Type', descCol: 'Description', riskCol: 'Risk', confirmCol: 'Confirmation', params: 'Parameters', noParams: 'no parameters', required: 'required',
    when: 'token required when', clouds: 'Cloud contours', verticals: 'Verticals', allVerticals: 'all', cloudName: { aws: 'international', yc: '`cenaly.ru`' },
    flags: { rootOnly: 'partner programme root only', requiresAiConsent: 'needs the AI consent where the brand requires it (`403 ai_consent_required`)', piiGated: 'personal data — per role rights' },
    resources: 'MCP resources', prompts: 'MCP prompts', prompt: 'Prompt', uri: 'URI', name: 'Title', args: 'Arguments (* required)',
    related: 'Related articles',
    relatedList: '- [Your AI works with Cenaly (MCP + OAuth)](/en/docs/ai-mcp)\n- [Step-by-step connection and cenaly-ai-kit](/en/docs/ai-mcp-connect)\n- [Accounting, books and projects with AI](/en/docs/ai-mcp-accounting)\n- [15 ready-made scenarios](/en/docs/ai-mcp-playbooks)\n- [MCP server of your own PBX](/en/docs/pbx-api-mcp)',
    inArticle: 'In this article',
  },
};
// Help-centre heading anchor — the same rule as headingSlug() in landing/src/lib/docs-markdown.ts.
const anchor = (h) => h.toLowerCase().replace(/[\s_]+/g, '-').replace(/[^\p{L}\p{N}-]+/gu, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
function paramType(p) {
  if (!p || typeof p !== 'object') return 'any';
  if (Array.isArray(p.enum)) return p.enum.map((v) => JSON.stringify(v)).join(' | ');
  if (p.type === 'array') return `array<${p.items ? paramType(p.items) : 'any'}>`;
  return Array.isArray(p.type) ? p.type.join('/') : p.type || 'any';
}
function buildDocsCatalog(snap, tools, lang) {
  const T = DOCS_TEXT[lang];
  const D = snap.dictionaries;
  const sbx = (t) => (t.name in snap.sandbox.tools ? snap.sandbox.tools[t.name] : t.meta.rootOnly ? 'hidden' : t.meta.risk === 'R0' ? 'not_in_sandbox' : 'preview');
  for (const d of D.domains) if (!DOCS_DOMAIN_TITLE[lang][d]) fail(`no ${lang} docs title for domain ${d}`);
  for (const v of D.riskWhy) if (!T.riskWhy[v]) fail(`no ${lang} docs label for riskWhy ${v}`);
  const counts = (list) => D.riskClasses.map((r) => list.filter((t) => t.meta.risk === r).length).join(' / ');
  const L = [];
  L.push('<!--', '@document', `title: ${T.title}`, `description: ${T.description(tools.length, snap.resources.length, snap.prompts.length)}`, 'type: reference', 'category: integration', 'protocol: MCP (Model Context Protocol 2025-06-18), streamable HTTP + OAuth 2.1', `language: ${lang}`, 'generated_by: ai-kit/scripts/generate-schemas.mjs', 'translate_locales: [ru, en]', '', '@technical', 'mcp_account_url: https://api.cenaly.com/llm/mcp/account', 'mcp_account_url_ru: https://api.cenaly.ru/llm/mcp/account', 'mcp_sandbox_url: https://api.cenaly.com/llm/mcp/sandbox', `tools_total: ${tools.length}`, `tools_by_risk: {${D.riskClasses.map((r) => `${r}: ${tools.filter((t) => t.meta.risk === r).length}`).join(', ')}}`, `resources_total: ${snap.resources.length}`, `prompts_total: ${snap.prompts.length}`, `sandbox_simulated_tools: ${Object.keys(snap.sandbox.tools).length}`, '-->', '');
  L.push(`# ${T.title}`, '', T.lead, '', `> ${T.generated}`, '');
  const doms = D.domains.filter((d) => tools.some((t) => t.meta.domain === d));
  L.push(`${T.inArticle}: [${T.summary.toLowerCase()}](#${anchor(T.summary)}), [${T.legend.toLowerCase()}](#${anchor(T.legend)}), ${doms.map((d) => `[${code(d)}](#${anchor(`${d} — ${DOCS_DOMAIN_TITLE[lang][d]}`)})`).join(', ')}, [${T.resources.toLowerCase()}](#${anchor(T.resources)}), [${T.prompts.toLowerCase()}](#${anchor(T.prompts)}).`, '');
  L.push(`## ${T.summary}`, '');
  L.push(table([T.domain, T.total, D.riskClasses.join(' / '), T.sandboxCol], doms.map((d) => {
    const list = tools.filter((t) => t.meta.domain === d);
    return [`[${code(d)}](#${anchor(`${d} — ${DOCS_DOMAIN_TITLE[lang][d]}`)}) ${DOCS_DOMAIN_TITLE[lang][d]}`, String(list.length), counts(list), String(list.filter((t) => t.name in snap.sandbox.tools).length)];
  }).concat([[`**${T.total}**`, `**${tools.length}**`, `**${counts(tools)}**`, `**${Object.keys(snap.sandbox.tools).length}**`]])), '');
  L.push(`## ${T.legend}`, '');
  L.push(table([T.riskH, T.meaning], D.riskClasses.map((r) => [code(r), T.risk[r]])), '');
  L.push(table([T.confirmH, T.meaning], D.confirmModes.map((c) => [code(c), T.confirm[c]])), '');
  L.push(table([T.sandboxH, T.meaning], Object.keys(T.sandbox).map((k) => [code(k), T.sandbox[k]])), '');
  L.push(T.rightsNote, '');
  for (const d of doms) {
    const list = tools.filter((t) => t.meta.domain === d);
    L.push(`## ${d} — ${DOCS_DOMAIN_TITLE[lang][d]}`, '', `${DOMAIN_DOC[d]} (${list.length}: ${counts(list)})`, '');
    L.push(table([T.tool, T.titleCol, T.riskCol, T.confirmCol, T.sandboxH], list.map((t) => [`[${code(t.name)}](#${anchor(t.name)})`, t.meta.annotations.title, t.meta.risk + (t.meta.riskWhy ? ` · ${T.riskWhy[t.meta.riskWhy]}` : ''), code(t.meta.confirmMode), code(sbx(t))])), '');
    for (const t of list) {
      const m = t.meta;
      L.push(`### ${t.name}`, '');
      const facts = [`**${T.riskCol}:** ${m.risk}${m.riskWhy ? ` (${T.riskWhy[m.riskWhy]})` : ''}`, `**${T.confirmCol}:** ${code(m.confirmMode)}${m.confirmRequiredWhen ? ` — ${T.when}: ${md(m.confirmRequiredWhen)}` : ''}`, `**${T.sandboxH}:** ${code(sbx(t))}`];
      const clouds = m.clouds ?? D.clouds;
      if (clouds.length !== D.clouds.length) facts.push(`**${T.clouds}:** ${clouds.map((c) => T.cloudName[c] || c).join(', ')}`);
      if (m.verticals !== 'all') facts.push(`**${T.verticals}:** ${(m.verticals || []).map(code).join(', ')}`);
      for (const f of ['rootOnly', 'requiresAiConsent', 'piiGated']) if (m[f]) facts.push(`**${T.flags[f]}**`);
      L.push(facts.join(' · '), '', md(t.description), '');
      const props = (t.inputSchema && t.inputSchema.properties) || {};
      const req = new Set(Array.isArray(t.inputSchema && t.inputSchema.required) ? t.inputSchema.required : []);
      const keys = Object.keys(props);
      if (!keys.length) L.push(`${T.params}: ${T.noParams}.`, '');
      else L.push(table([T.params, T.typeCol, T.descCol], keys.map((k) => [code(k) + (req.has(k) ? ` (${T.required})` : ''), paramType(props[k]), props[k] && props[k].description ? props[k].description : ''])), '');
    }
  }
  L.push(`## ${T.resources}`, '');
  L.push(table([T.uri, T.name, 'MIME'], [...snap.resources].sort((a, b) => (a.uri < b.uri ? -1 : 1)).map((r) => [code(r.uri), r.title, r.mimeType])), '');
  L.push(`## ${T.prompts}`, '');
  L.push(table([T.prompt, T.name, T.args], [...snap.prompts].sort((a, b) => (a.name < b.name ? -1 : 1)).map((p) => [code(p.name), p.title, (p.arguments || []).map((a) => a.name + (a.required ? '*' : '')).join(', ') || '—'])), '');
  L.push(`## ${T.related}`, '', T.relatedList, '');
  return L.join('\n');
}

// ── main ─────────────────────────────────────────────────────────────────────
function main() {
  const snap = loadSnapshot();
  const tools = sortTools(snap);
  const names = new Set();
  for (const t of tools) {
    if (names.has(t.name)) fail(`duplicate tool ${t.name}`);
    names.add(t.name);
  }
  for (const n of Object.keys(snap.sandbox.tools)) if (!names.has(n)) fail(`sandbox simulates unknown tool ${n}`);
  const kitTexts = kitTextFiles().map((f) => readFileSync(f, 'utf8'));
  const outputs = {
    'schemas/tools-manifest.json': JSON.stringify(buildManifest(snap, tools), null, 2) + '\n',
    'schemas/domain-model.md': buildDomainModel(snap, tools) + '\n',
    'schemas/error-codes.md': buildErrorCodes(snap, kitTexts) + '\n',
  };
  // Help-centre article (monorepo only): landing/src/docs/ai-mcp-catalog.md and its English translation.
  if (existsSync(DOCS_DIR)) for (const [lang, rel] of Object.entries(DOCS_CATALOG)) outputs[relative(KIT, join(DOCS_DIR, rel))] = buildDocsCatalog(snap, tools, lang) + '\n';
  let drift = 0;
  for (const [rel, text] of Object.entries(outputs)) {
    const file = join(KIT, rel);
    const cur = existsSync(file) ? readFileSync(file, 'utf8') : null;
    if (cur === text) {
      console.log(`  = ${rel}`);
      continue;
    }
    if (CHECK) {
      drift++;
      console.error(`  ✗ ${rel} is out of date`);
    } else {
      writeFileSync(file, text);
      console.log(`  ✎ ${rel}`);
    }
  }
  if (CHECK && drift) {
    console.error(`generate-schemas --check: ${drift} file(s) drifted from the MCP registry — run: node ${relative(process.cwd(), fileURLToPath(import.meta.url))}`);
    process.exit(1);
  }
  console.log(`generate-schemas: ${tools.length} tools, ${snap.resources.length} resources, ${snap.prompts.length} prompts${CHECK ? ' — no drift' : ''}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
