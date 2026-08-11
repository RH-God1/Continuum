import type {
  BazaarCandidate,
  BazaarSearchItem,
  BazaarSearchPage,
  BazaarToolObservation,
} from '../src/types.js';

export const FULL_GMAIL_APP_ID = 'dcbc93b2-a426-f111-ad1d-0ea9a5017e89';
export const READ_ONLY_GMAIL_APP_ID = 'e98f94b9-b034-f111-ad1d-0ea9a5017e89';
export const AUTH_MANAGER_SKILL_ID = 'd480453e-f36b-1410-8464-00039ce7df11';
export const OBSERVED_AT = '2026-08-08T08:00:00.000Z';

const fullTools: readonly BazaarToolObservation[] = [
  {
    name: 'GMAIL_SEARCH_EMAILS',
    slug: 'gmail_search_emails',
    description: 'Search messages in the authenticated Gmail account.',
    method: 'GET',
  },
  {
    name: 'GMAIL_SEND_EMAIL',
    slug: 'gmail_send_email',
    description: 'Send an email from the connected Gmail account.',
    method: 'POST',
  },
  {
    name: 'GMAIL_MODIFY_LABELS',
    slug: 'gmail_modify_labels',
    description: 'Update labels on a Gmail message.',
    method: 'PATCH',
  },
  {
    name: 'GMAIL_DELETE_MESSAGE',
    slug: 'gmail_delete_message',
    description: 'Delete a Gmail message.',
    method: 'DELETE',
  },
];

const readOnlyTools: readonly BazaarToolObservation[] = [
  {
    name: 'GMAIL_SEARCH_EMAILS',
    slug: 'gmail_search_emails',
    description: 'Search emails in the authenticated Gmail account.',
    method: 'GET',
  },
  {
    name: 'GMAIL_GET_MESSAGE',
    slug: 'gmail_get_message',
    description: 'Get one Gmail message from the connected account.',
    method: 'GET',
  },
];

export const fullGmailCandidate = (
  overrides: Partial<BazaarCandidate> = {},
): BazaarCandidate => ({
  kind: 'app',
  id: FULL_GMAIL_APP_ID,
  name: 'Gmail',
  description: 'Search, label, send, and manage Gmail messages.',
  provider: 'Composio',
  tier: 'community',
  source: 'composio',
  version: '1.0.0',
  createdAt: '2026-01-15T00:00:00.000Z',
  equippedCount: 128,
  authType: 'oauth2',
  approvedCatalogField: null,
  minCoreVersion: null,
  declaredToolCount: fullTools.length,
  tools: fullTools,
  toolSurface: 'observed',
  normalizationIssues: [],
  sourceEndpoint: `https://api.build.hellominds.ai/v1/bazaar/apps/${FULL_GMAIL_APP_ID}`,
  observedAt: OBSERVED_AT,
  ...overrides,
});

export const readOnlyGmailCandidate = (
  overrides: Partial<BazaarCandidate> = {},
): BazaarCandidate => ({
  ...fullGmailCandidate(),
  id: READ_ONLY_GMAIL_APP_ID,
  name: 'Gmail Read Only',
  description: 'Read-only Gmail search and message retrieval.',
  declaredToolCount: readOnlyTools.length,
  tools: readOnlyTools,
  sourceEndpoint: `https://api.build.hellominds.ai/v1/bazaar/apps/${READ_ONLY_GMAIL_APP_ID}`,
  ...overrides,
});

export const skillCandidate = (
  overrides: Partial<BazaarCandidate> = {},
): BazaarCandidate => ({
  kind: 'skill',
  id: AUTH_MANAGER_SKILL_ID,
  name: 'Google Auth Manager',
  description: 'Helps coordinate Google account authentication.',
  provider: null,
  tier: null,
  source: 'bazaar',
  version: null,
  createdAt: '2026-06-01T00:00:00.000Z',
  equippedCount: 3,
  authType: null,
  approvedCatalogField: null,
  minCoreVersion: null,
  declaredToolCount: null,
  tools: [],
  toolSurface: 'not_exposed',
  normalizationIssues: [],
  sourceEndpoint: `https://api.build.hellominds.ai/v1/bazaar/skills/${AUTH_MANAGER_SKILL_ID}`,
  observedAt: OBSERVED_AT,
  ...overrides,
});

export const searchItemFor = (
  candidate: BazaarCandidate,
  overrides: Partial<BazaarSearchItem> = {},
): BazaarSearchItem => ({
  kind: candidate.kind,
  id: candidate.id,
  name: candidate.name,
  description: candidate.description,
  provider: candidate.provider,
  tier: candidate.tier,
  source: candidate.source,
  version: candidate.version,
  createdAt: candidate.createdAt,
  equippedCount: candidate.equippedCount,
  declaredToolCount: candidate.declaredToolCount,
  ...overrides,
});

export const searchPageFor = (
  candidate: BazaarCandidate,
  overrides: Partial<BazaarSearchPage> = {},
): BazaarSearchPage => ({
  totalCount: 1,
  page: 1,
  pageSize: 20,
  items: [searchItemFor(candidate)],
  ...overrides,
});
