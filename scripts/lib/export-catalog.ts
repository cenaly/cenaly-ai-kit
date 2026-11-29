/**
 * Monorepo-only extractor for ai-kit/scripts/generate-schemas.mjs.
 *
 * Loads the production MCP registry of the Cenaly account server (the same registry the live
 * `/llm/mcp/account` endpoint answers `tools/list` with) and writes a plain JSON snapshot to the path
 * given as the first argument. Nothing here talks to the network or to storage: the registry is built
 * from static tool descriptors.
 *
 *   tsx ai-kit/scripts/lib/export-catalog.ts /tmp/catalog.json
 */
import { writeFileSync } from 'node:fs';
import { exportAccountMcpManifest, exportAccountMcpResourcesAndPrompts } from '../../../lambdas/rest-api-handler/src/llm';
import {
  MCP_AUTH_SCOPES,
  MCP_BUSINESS_TYPES,
  MCP_CLOUDS,
  MCP_CONFIRM_ERROR_HINT,
  MCP_CONFIRM_ERROR_STATUS,
  MCP_CONFIRM_MODES,
  MCP_CONFIRM_PREFIX,
  MCP_CONFIRM_TTL_LONG_SEC,
  MCP_CONFIRM_TTL_SHORT_SEC,
  MCP_DOMAINS,
  MCP_RISK_CLASSES,
  MCP_RISK_WHY,
} from '../../../lambdas/rest-api-handler/src/mcp-meta/types';
import { MCP_GATE_MESSAGE } from '../../../lambdas/rest-api-handler/src/mcp-meta/registry';
import {
  APPOINTMENT_BOOKING_VERTICALS_MIRROR,
  DEFAULT_BUSINESS_TYPE_MIRROR,
  TERMS_PRESETS_MIRROR,
  VERTICAL_PROFILES_MIRROR,
} from '../../../lambdas/rest-api-handler/src/llm-mcp-resources';
import { SANDBOX_ABOUT_URI, SANDBOX_TOOLS } from '../../../lambdas/rest-api-handler/src/llm-sandbox';

const out = process.argv[2];
if (!out) {
  console.error('usage: export-catalog.ts <out.json>');
  process.exit(2);
}

const { resources, prompts } = exportAccountMcpResourcesAndPrompts();
const snapshot = {
  tools: exportAccountMcpManifest(),
  resources,
  prompts,
  dictionaries: {
    domains: MCP_DOMAINS,
    riskClasses: MCP_RISK_CLASSES,
    riskWhy: MCP_RISK_WHY,
    confirmModes: MCP_CONFIRM_MODES,
    authScopes: MCP_AUTH_SCOPES,
    clouds: MCP_CLOUDS,
    businessTypes: MCP_BUSINESS_TYPES,
  },
  gateErrors: MCP_GATE_MESSAGE,
  confirm: {
    prefix: MCP_CONFIRM_PREFIX,
    ttlShortSec: MCP_CONFIRM_TTL_SHORT_SEC,
    ttlLongSec: MCP_CONFIRM_TTL_LONG_SEC,
    errorStatus: MCP_CONFIRM_ERROR_STATUS,
    errorHint: MCP_CONFIRM_ERROR_HINT,
  },
  verticals: {
    defaultBusinessType: DEFAULT_BUSINESS_TYPE_MIRROR,
    profiles: VERTICAL_PROFILES_MIRROR,
    termsPresets: TERMS_PRESETS_MIRROR,
    appointmentBooking: APPOINTMENT_BOOKING_VERTICALS_MIRROR,
  },
  sandbox: {
    aboutUri: SANDBOX_ABOUT_URI,
    tools: Object.fromEntries(Object.entries(SANDBOX_TOOLS).map(([name, t]) => [name, (t as { effect: string }).effect])),
  },
};
writeFileSync(out, JSON.stringify(snapshot));
