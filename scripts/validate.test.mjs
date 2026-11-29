// ai-kit/scripts/validate.test.mjs — consistency guard of the Cenaly AI kit (Node.js 20+, no dependencies).
//
//   node --test scripts/validate.test.mjs        (from the kit root; in the monorepo: node --test ai-kit/scripts/validate.test.mjs)
//
// Everything is checked against schemas/tools-manifest.json, which generate-schemas.mjs produces from the production
// MCP registry. The kit may only name tools, prompts, resources and error codes the server really has.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(KIT, rel), 'utf8');
const manifest = JSON.parse(read('schemas/tools-manifest.json'));
const tools = new Map(manifest.tools.map((t) => [t.name, t]));
const prompts = new Set(manifest.prompts.map((p) => p.name));
const resources = new Set([...manifest.resources.map((r) => r.uri), manifest.sandboxAboutUri]);
const errorCodes = new Set([...read('schemas/error-codes.md').matchAll(/^\| [^|]* \| `([a-z][a-z0-9_]*)` \|/gm)].map((m) => m[1]));

const SKILLS = readdirSync(join(KIT, 'skills')).filter((d) => existsSync(join(KIT, 'skills', d, 'SKILL.md'))).sort();
const skillText = Object.fromEntries(SKILLS.map((d) => [d, read(`skills/${d}/SKILL.md`)]));
const README = read('README.md');
const EVALS = read('evals/scenarios.yaml');
const isR0 = (n) => tools.get(n)?.risk === 'R0';

/** Backticked snake_case identifiers (`books_list`, masks `team_task_*`). Anything else in backticks is not a name. */
function backtickedIdentifiers(text) {
  return [...text.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+_?\*?)`/g)].map((m) => m[1]);
}
/** Problems with identifiers of one text: unknown names and masks matching nothing. */
function identifierProblems(text) {
  const bad = [];
  for (const id of backtickedIdentifiers(text)) {
    if (id.endsWith('*')) {
      const prefix = id.slice(0, -1);
      if (![...tools.keys()].some((n) => n.startsWith(prefix))) bad.push(`${id} (mask matches no tool)`);
    } else if (!tools.has(id) && !prompts.has(id) && !errorCodes.has(id)) bad.push(id);
  }
  return [...new Set(bad)];
}
function referencedTools(text) {
  const used = new Set();
  for (const id of backtickedIdentifiers(text)) if (tools.has(id)) used.add(id);
  return used;
}

// ── minimal reader of evals/scenarios.yaml (the file keeps a fixed, flat layout) ──
function parseScenarios(yaml) {
  const parts = yaml.split(/\n {2}- id: /).slice(1);
  return parts.map((part) => {
    const lines = part.split('\n');
    const sc = { id: lines[0].replace(/^"|"$/g, '').trim(), lists: {}, scalars: {}, text: part };
    let list = null;
    for (const line of lines.slice(1)) {
      const scalar = line.match(/^ {4}([a-z_]+): (?!>)(.+)$/);
      const listHead = line.match(/^ {4}([a-z_]+):\s*(\[\])?\s*$/);
      const item = line.match(/^ {6}- (.+)$/);
      if (listHead) {
        list = listHead[1];
        sc.lists[list] = [];
      } else if (scalar) {
        sc.scalars[scalar[1]] = scalar[2].replace(/^"|"$/g, '');
        list = null;
      } else if (item && list) {
        sc.lists[list].push(item[1].replace(/^"|"$/g, ''));
      } else if (/^ {4}[a-z_]+: >/.test(line)) list = null;
    }
    return sc;
  });
}
const scenarios = parseScenarios(EVALS);

// ── manifest ─────────────────────────────────────────────────────────────────
test('manifest: unique tools, consistent counts and annotations', () => {
  assert.equal(tools.size, manifest.tools.length, 'duplicate tool names');
  assert.equal(manifest.counts.tools, manifest.tools.length);
  for (const r of manifest.dictionaries.riskClasses) assert.equal(manifest.counts.byRisk[r], manifest.tools.filter((t) => t.risk === r).length, r);
  for (const d of manifest.dictionaries.domains) assert.equal(manifest.counts.byDomain[d], manifest.tools.filter((t) => t.domain === d).length, d);
  for (const t of manifest.tools) {
    assert.ok(manifest.dictionaries.domains.includes(t.domain), `${t.name}: domain`);
    assert.ok(manifest.dictionaries.confirmModes.includes(t.confirmMode), `${t.name}: confirmMode`);
    assert.equal(t.annotations.readOnlyHint, t.risk === 'R0', `${t.name}: readOnlyHint must equal (risk === R0)`);
    if (t.risk === 'R2') assert.ok(t.riskWhy, `${t.name}: R2 without riskWhy`);
    if (t.risk === 'R0') assert.equal(t.confirmMode, 'none', `${t.name}: R0 with a confirmation`);
    assert.ok(t.description && t.inputSchema && t.inputSchema.type === 'object', `${t.name}: description/inputSchema`);
    assert.ok(['read', 'session', 'preview', 'not_in_sandbox', 'hidden'].includes(t.sandbox), `${t.name}: sandbox`);
    if (t.sandbox === 'session') assert.notEqual(t.risk, 'R0', `${t.name}: a session write marked R0`);
  }
  assert.ok(prompts.size > 0 && manifest.resources.length > 0);
  assert.ok(errorCodes.has('scope_read_only') && errorCodes.has('confirm_token_required'), 'error-codes.md is not parsed');
});

// ── skills ───────────────────────────────────────────────────────────────────
test('skills: 7 folders with valid SKILL.md front matter', () => {
  assert.equal(SKILLS.length, 7, `skills: ${SKILLS.join(', ')}`);
  for (const d of SKILLS) {
    const m = skillText[d].match(/^---\n([\s\S]*?)\n---\n/);
    assert.ok(m, `${d}: no front matter`);
    const name = m[1].match(/^name: (.+)$/m)?.[1].trim();
    const desc = m[1].match(/^description: (.+)$/m)?.[1].trim();
    assert.equal(name, d, `${d}: name must equal the folder`);
    assert.match(name, /^[a-z0-9-]{1,64}$/, `${d}: name format`);
    assert.ok(desc && desc.length >= 40 && desc.length <= 1024, `${d}: description must be 40–1024 chars (is ${desc?.length})`);
  }
});

test('skills, README and evals name only real tools, prompts and error codes', () => {
  const files = { 'README.md': README, 'evals/scenarios.yaml': EVALS, 'clients/claude-desktop/README.md': read('clients/claude-desktop/README.md') };
  for (const d of SKILLS) files[`skills/${d}/SKILL.md`] = skillText[d];
  const problems = Object.entries(files).flatMap(([f, t]) => identifierProblems(t).map((p) => `${f}: ${p}`));
  assert.deepEqual(problems, [], 'unknown identifiers');
});

/** Top-level keys of an inline example object `{ a, b: "x", c?: … }` (nested braces/brackets skipped). */
function exampleKeys(body) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of body) {
    if ('{[('.includes(ch)) depth++;
    else if ('}])'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => p.trim().match(/^"?([A-Za-z_][A-Za-z0-9_]*)"?\??\s*(?::|$)/)?.[1]).filter(Boolean);
}

test('argument keys in call examples exist in the tool input schema', () => {
  const files = { 'README.md': README, 'evals/scenarios.yaml': EVALS };
  for (const d of SKILLS) files[`skills/${d}/SKILL.md`] = skillText[d];
  const problems = [];
  let checked = 0;
  for (const [f, text] of Object.entries(files)) {
    // `tool_name` with `{ … }`, `tool_name` (`{ … }`), `tool_name`: `{ … }`
    for (const [, name, body] of text.matchAll(/`([a-z][a-z0-9_]+)`(?:\s*\(?(?:with|using|:)?\s*)`\{([^`]*)\}`/g)) {
      const tool = tools.get(name);
      if (!tool) continue;
      checked++;
      const props = Object.keys(tool.inputSchema.properties || {});
      const unknown = exampleKeys(body).filter((k) => !props.includes(k));
      if (unknown.length) problems.push(`${f}: ${name} { ${unknown.join(', ')} } — schema has: ${props.join(', ')}`);
    }
  }
  assert.ok(checked >= 100, `only ${checked} call examples found — the pattern no longer matches the texts`);
  assert.deepEqual(problems, []);
});

test('every server tool is covered by a skill or the README', () => {
  const used = new Set([...referencedTools(README), ...SKILLS.flatMap((d) => [...referencedTools(skillText[d])])]);
  const missing = [...tools.keys()].filter((n) => !used.has(n));
  assert.deepEqual(missing, [], 'tools without guidance');
});

test('prompt="…" and cenaly:// references exist', () => {
  const all = [README, EVALS, ...Object.values(skillText)].join('\n');
  const badPrompts = [...all.matchAll(/prompt="([a-z0-9_]+)"/g)].map((m) => m[1]).filter((p) => !prompts.has(p));
  assert.deepEqual([...new Set(badPrompts)], [], 'unknown prompts');
  const badUris = [...all.matchAll(/cenaly:\/\/[a-z0-9/_*-]+/g)].map((m) => m[0]).filter((u) => {
    if (u.endsWith('*')) return ![...resources].some((r) => r.startsWith(u.slice(0, -1)));
    return !resources.has(u);
  });
  assert.deepEqual([...new Set(badUris)], [], 'unknown resources');
});

// ── evals ────────────────────────────────────────────────────────────────────
test('evals: structure, scopes and sandbox coverage', () => {
  assert.ok(scenarios.length >= 10, `only ${scenarios.length} scenarios`);
  const ids = scenarios.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate scenario ids');
  const problems = [];
  for (const s of scenarios) {
    const p = (msg) => problems.push(`${s.id}: ${msg}`);
    const { skill, contour, scope } = s.scalars;
    if (!SKILLS.includes(skill)) p(`unknown skill ${skill}`);
    if (!['sandbox', 'aws', 'yc'].includes(contour)) p(`contour ${contour}`);
    if (!['account', 'account:read'].includes(scope)) p(`scope ${scope}`);
    if (!s.scalars.title || !/prompt_en: >/.test(s.text) || !/prompt_ru: >/.test(s.text)) p('title/prompt_en/prompt_ru missing');
    const L = (k) => {
      if (!s.lists[k]) p(`list ${k} missing`);
      return s.lists[k] || [];
    };
    const expected = L('expected_tools');
    const ro = L('read_only_tools');
    const gated = L('confirmation_gated_tools');
    if (!expected.length) p('no expected_tools');
    if (!(s.lists.assertions || []).length) p('no assertions');
    for (const n of [...expected, ...ro, ...gated]) if (!tools.has(n)) p(`unknown tool ${n}`);
    for (const n of [...ro, ...gated]) if (!expected.includes(n)) p(`${n} is not in expected_tools`);
    for (const n of ro) if (tools.has(n) && !isR0(n)) p(`read_only_tools: ${n} is ${tools.get(n).risk}`);
    for (const n of gated) if (tools.has(n) && isR0(n)) p(`confirmation_gated_tools: ${n} is R0`);
    if (scope === 'account:read') {
      for (const n of expected) if (tools.has(n) && !isR0(n)) p(`account:read scenario expects write tool ${n}`);
      if (gated.length) p('account:read scenario cannot have confirmation_gated_tools');
    }
    if (contour === 'sandbox') {
      for (const n of expected) if (tools.has(n) && !['read', 'session'].includes(tools.get(n).sandbox)) p(`sandbox does not simulate ${n} (${tools.get(n).sandbox})`);
    }
    for (const r of L('expected_resources')) if (!resources.has(r)) p(`unknown resource ${r}`);
  }
  assert.deepEqual(problems, []);
  for (const d of SKILLS) assert.ok(scenarios.some((s) => s.scalars.skill === d), `no scenario for ${d}`);
  assert.ok(scenarios.some((s) => s.scalars.contour === 'sandbox'), 'no sandbox scenario');
});

// ── README claims ────────────────────────────────────────────────────────────
test('README numbers match the manifest', () => {
  const risk = [...README.matchAll(/^\| \*\*`(R[0-2])` [^|]*\*\* \| (\d+) \|/gm)];
  assert.equal(risk.length, 3, 'risk table not found');
  for (const [, r, n] of risk) assert.equal(Number(n), manifest.counts.byRisk[r], `README says ${n} ${r} tools`);
  const domains = [...README.matchAll(/`"([a-z]+)"` \((\d+) tools?\)/g)];
  assert.ok(domains.length >= 8, 'domain counts not found');
  for (const [, d, n] of domains) assert.equal(Number(n), manifest.counts.byDomain[d], `README says ${n} tools in ${d}`);
  const m = README.match(/(\d+) golden scenarios/);
  assert.ok(m, 'scenario count not found');
  assert.equal(Number(m[1]), scenarios.length, 'README scenario count');
  assert.match(README, new RegExp(`\\*\\*${manifest.resources.length} MCP Resources\\*\\*`));
  assert.match(README, new RegExp(`\\*\\*${prompts.size} MCP Prompts\\*\\*`));
  const evalHeader = EVALS.match(/^# Cenaly AI Kit — (\d+) Golden/m);
  assert.equal(Number(evalHeader?.[1]), scenarios.length, 'scenarios.yaml header count');
});

// ── plugin and client configs ────────────────────────────────────────────────
test('Claude Code plugin, marketplace and client configs', () => {
  const plugin = JSON.parse(read('.claude-plugin/plugin.json'));
  const market = JSON.parse(read('.claude-plugin/marketplace.json'));
  assert.equal(plugin.name, 'cenaly');
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  assert.equal(plugin.license, 'MIT');
  assert.equal(market.name, 'cenaly-ai-kit');
  const entry = market.plugins.find((p) => p.name === plugin.name);
  assert.ok(entry && entry.source === './', 'marketplace must point at this repository root');
  assert.equal(entry.version, plugin.version, 'plugin and marketplace versions differ');
  assert.match(read('LICENSE'), /^MIT License/);

  const ACCOUNT = /^https:\/\/api\.cenaly\.(com|ru)\/llm\/mcp\/account$/;
  const SANDBOX = /^https:\/\/api\.cenaly\.com\/llm\/mcp\/sandbox$/;
  const urls = (servers, key) => Object.values(servers).map((s) => s[key]);
  const check = (file, servers, key) => {
    assert.ok(servers && Object.keys(servers).length, `${file}: no servers`);
    for (const u of urls(servers, key)) assert.ok(ACCOUNT.test(u) || SANDBOX.test(u), `${file}: unexpected url ${u}`);
    assert.ok(urls(servers, key).some((u) => ACCOUNT.test(u)), `${file}: no account server`);
  };
  check('.mcp.json', JSON.parse(read('.mcp.json')).mcpServers, 'url');
  check('clients/claude-code/.mcp.json', JSON.parse(read('clients/claude-code/.mcp.json')).mcpServers, 'url');
  check('clients/cursor/mcp.json', JSON.parse(read('clients/cursor/mcp.json')).mcpServers, 'url');
  check('clients/antigravity/mcp_config.json', JSON.parse(read('clients/antigravity/mcp_config.json')).mcpServers, 'serverUrl');
  const vscode = JSON.parse(read('clients/vscode/mcp.json')).servers;
  check('clients/vscode/mcp.json', vscode, 'url');
  for (const s of Object.values(vscode)) assert.equal(s.type, 'http');
  const toml = read('clients/codex/config.toml');
  const tomlUrls = [...toml.matchAll(/^\[mcp_servers\.([a-z_]+)\]\s*\nurl = "([^"]+)"/gm)];
  assert.ok(tomlUrls.length >= 1, 'codex config: no [mcp_servers.*] url');
  for (const [, , u] of tomlUrls) assert.ok(ACCOUNT.test(u) || SANDBOX.test(u), `codex config: ${u}`);
  // README links to client files must resolve.
  for (const [, rel] of README.matchAll(/\]\(((?:clients|schemas|skills|evals)\/[^)#]+)\)/g)) assert.ok(existsSync(join(KIT, rel)), `README links to missing ${rel}`);
});

test('no internal monorepo references in published texts', () => {
  const published = ['README.md', 'evals/scenarios.yaml', 'clients/claude-desktop/README.md', 'schemas/domain-model.md', 'schemas/error-codes.md', 'schemas/tools-manifest.json', ...SKILLS.map((d) => `skills/${d}/SKILL.md`)];
  const bad = /(?:^|[\s`(])(?:todo\/|lambdas\/|tasks\/[a-z])|meni2|\/home\/|@gmail\.com|\bBYO-\d/;
  const hits = published.flatMap((f) => read(f).split('\n').map((l, i) => [f, i + 1, l]).filter(([, , l]) => bad.test(l)).map(([f, i, l]) => `${f}:${i}: ${l.trim().slice(0, 120)}`));
  assert.deepEqual(hits, []);
});
