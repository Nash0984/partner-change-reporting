import {
  createRuleRecordResolver,
  evaluateRuleRecord,
} from './rule-record-engine.js';
import {SHARED_RULE_RELEASES_SCHEMA} from './shared-rule-schema.js';
import {runZ3} from './z3-engine.js';
import {stripTrailingSlashes} from '../lib/strip-trailing-slashes.js';
import {
  JURISDICTION_PACKAGES,
  PROGRAM_CATALOG,
  findProgram,
  normalizeJurisdictionCode,
} from './program-catalog.js';
import {
  filterProgramsForScope,
  isJurisdictionWithinInstance,
} from './instance-scope.js';

export {SHARED_RULE_RELEASES_SCHEMA};

export const DEFAULT_RULES_API_ORIGIN =
  'https://rules.appliedpolicysystems.com';

const LIVE_RELEASE_CACHE_TTL_MS = 60_000;
let cachedLiveRelease = null;
let cachedLiveReleaseAt = 0;
let cachedLiveReleaseOrigin = '';

function resolveRulesApiOrigin(env = process.env) {
  const configured =
    typeof env?.RULES_API_ORIGIN === 'string'
      ? env.RULES_API_ORIGIN.trim()
      : '';
  if (configured.toLowerCase() === 'disabled') return null;
  if (configured) return stripTrailingSlashes(configured);
  if (env?.NODE_ENV === 'test') return null;
  return DEFAULT_RULES_API_ORIGIN;
}

function toRulesJawnJurisdiction(jurisdiction) {
  const normalized = normalizeJurisdictionCode(jurisdiction);
  if (!normalized || normalized === 'US') return 'US';
  if (normalized === 'US-PA-PHL' || normalized === 'PHL') return 'PHL';
  if (normalized.startsWith('US-')) return normalized.slice(3);
  return normalized;
}

async function fetchLiveRulesRelease(env = process.env) {
  const origin = resolveRulesApiOrigin(env);
  if (!origin) return null;
  const now = Date.now();
  if (
    cachedLiveRelease &&
    cachedLiveReleaseOrigin === origin &&
    now - cachedLiveReleaseAt < LIVE_RELEASE_CACHE_TTL_MS
  ) {
    return cachedLiveRelease;
  }
  try {
    const response = await fetch(`${origin}/v1/releases/latest`, {
      headers: {Accept: 'application/json'},
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const release = {
      releaseTag: data.version || data.commit,
      repository: data.repository || 'Nash0984/benefit-and-tax-rules',
      commitSha: data.commit || null,
      tagSha: null,
      ruleCount: Number(data.rules || 0),
      programCount: Number(data.programs || 0),
      jurisdictionCount: Number(data.jurisdictions || 0),
      factCount: Number(data.facts || 0),
      loadedAt: data.publishedAt || null,
      source: 'rules-jawn-api',
      apiOrigin: origin,
    };
    cachedLiveRelease = release;
    cachedLiveReleaseAt = now;
    cachedLiveReleaseOrigin = origin;
    return release;
  } catch {
    return null;
  }
}

function collectReferencedIds(node, refs) {
  if (Array.isArray(node)) {
    for (const item of node) collectReferencedIds(item, refs);
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (typeof node.ref === 'string') refs.add(node.ref);
  if (node.op === 'lookup' && typeof node.table === 'string')
    refs.add(node.table);
  if (node.op === 'lookupAddl') {
    if (typeof node.table === 'string') refs.add(node.table);
    if (typeof node.addl === 'string') refs.add(node.addl);
  }
  for (const value of Object.values(node)) collectReferencedIds(value, refs);
}

async function getLocalSharedRuleRelease(q) {
  if (typeof q !== 'function') return null;
  try {
    const rows = await q(
      `select release_tag, repository, commit_sha, tag_sha,
              rule_count, program_count, jurisdiction_count, fact_count, loaded_at
       from shared_rule_releases
       where is_active = true
       order by loaded_at desc
       limit 1`,
    );
    const row = rows[0];
    if (!row) return null;
    return {
      releaseTag: row.release_tag,
      repository: row.repository,
      commitSha: row.commit_sha,
      tagSha: row.tag_sha,
      ruleCount: Number(row.rule_count),
      programCount: Number(row.program_count),
      jurisdictionCount: Number(row.jurisdiction_count),
      factCount: Number(row.fact_count),
      loadedAt: row.loaded_at,
      source: 'local-db',
    };
  } catch {
    return null;
  }
}

export async function getActiveSharedRuleRelease(q, env = process.env) {
  const local = await getLocalSharedRuleRelease(q);
  if (local) return local;
  return fetchLiveRulesRelease(env);
}

export async function listSharedRuleRecords(
  q,
  jurisdiction,
  env = process.env,
) {
  const jurisdictionOrder =
    typeof jurisdiction === 'string'
      ? jurisdictionSearchOrder(jurisdiction)
      : [];
  if (!jurisdictionOrder.length) {
    return {errorStatus: 400, error: 'Choose a recognized jurisdiction code.'};
  }

  const local = await getLocalSharedRuleRelease(q);
  if (local) {
    const rows = await q(
      `select rule_id, jurisdiction, program, kind, unit, record, content_sha256
       from shared_rule_records
       where release_tag = $1 and jurisdiction = any($2::text[])
       order by program, rule_id, array_position($2::text[], jurisdiction)
       limit 500`,
      [local.releaseTag, jurisdictionOrder],
    );
    return {
      releaseTag: local.releaseTag,
      source: 'local-db',
      records: rows,
    };
  }

  const origin = resolveRulesApiOrigin(env);
  if (!origin) {
    return {releaseTag: null, source: 'catalog', records: []};
  }
  const jawnJurisdiction = toRulesJawnJurisdiction(jurisdiction);
  try {
    const [release, response] = await Promise.all([
      fetchLiveRulesRelease(env),
      fetch(
        `${origin}/v1/rules?jurisdiction=${encodeURIComponent(jawnJurisdiction)}&limit=200`,
        {
          headers: {Accept: 'application/json'},
          signal: AbortSignal.timeout(5000),
        },
      ),
    ]);
    if (!response.ok) {
      return {
        releaseTag: release?.releaseTag || null,
        source: 'rules-jawn-api',
        records: [],
      };
    }
    const payload = await response.json();
    const records = Array.isArray(payload.rules)
      ? payload.rules.map(rule => ({
          rule_id: rule.id,
          jurisdiction: rule.jurisdiction,
          program: rule.program,
          kind: rule.kind || null,
          unit: rule.unit || null,
          title: rule.title || null,
          record: rule,
        }))
      : [];
    return {
      releaseTag:
        response.headers.get('rules-release-version') ||
        release?.releaseTag ||
        null,
      source: 'rules-jawn-api',
      records,
    };
  } catch {
    return {releaseTag: null, source: 'rules-jawn-api', records: []};
  }
}

function catalogAgencyScopeOptions(releaseTag = null) {
  const programsByJurisdiction = {};
  const jurisdictions = [];
  const allProgramCodes = PROGRAM_CATALOG.map(program => program.code);
  for (const [code, item] of Object.entries(JURISDICTION_PACKAGES)) {
    const available = filterProgramsForScope({
      jurisdictionCode: code,
      enabledPrograms: allProgramCodes,
    }).filter(program =>
      isJurisdictionWithinInstance(
        normalizeJurisdictionCode(program.jurisdictionScope || 'US'),
        code,
      ),
    );
    if (!available.length) continue;
    programsByJurisdiction[code] = available
      .map(program => program.code)
      .sort();
    jurisdictions.push({
      code,
      name: item.name,
      unitType: item.unitType,
      parentCode: item.parentCode,
    });
  }
  return {
    releaseTag,
    jurisdictions,
    programsByJurisdiction,
  };
}

export async function getAgencyScopeOptions(q, env = process.env) {
  const local = await getLocalSharedRuleRelease(q);
  if (!local) {
    const live = await fetchLiveRulesRelease(env);
    return catalogAgencyScopeOptions(live?.releaseTag || null);
  }
  const rows = await q(
    `select distinct jurisdiction, program
     from shared_rule_records
     where release_tag = $1
     order by jurisdiction, program`,
    [local.releaseTag],
  );
  if (!rows.length) return catalogAgencyScopeOptions(local.releaseTag);

  const programsByJurisdiction = {};
  const jurisdictionCodes = new Set(Object.keys(JURISDICTION_PACKAGES));
  const programCodes = new Set(PROGRAM_CATALOG.map(program => program.code));
  const rulesByJurisdiction = new Map();
  for (const row of rows) {
    const jurisdiction = normalizeJurisdictionCode(row.jurisdiction);
    const program = findProgram(row.program);
    if (
      !jurisdictionCodes.has(jurisdiction) ||
      !program ||
      !programCodes.has(program.code)
    ) {
      continue;
    }
    const programs = rulesByJurisdiction.get(jurisdiction) || new Set();
    programs.add(program.code);
    rulesByJurisdiction.set(jurisdiction, programs);
  }

  const jurisdictions = [];
  for (const [code, item] of Object.entries(JURISDICTION_PACKAGES)) {
    const inheritedRulePrograms = new Set();
    let cursor = code;
    while (cursor) {
      for (const program of rulesByJurisdiction.get(cursor) || [])
        inheritedRulePrograms.add(program);
      cursor = JURISDICTION_PACKAGES[cursor]?.parentCode || null;
    }
    const available = filterProgramsForScope({
      jurisdictionCode: code,
      enabledPrograms: [...inheritedRulePrograms],
    }).filter(program =>
      isJurisdictionWithinInstance(
        normalizeJurisdictionCode(program.jurisdictionScope || 'US'),
        code,
      ),
    );
    if (!available.length) continue;
    programsByJurisdiction[code] = available
      .map(program => program.code)
      .sort();
    jurisdictions.push({
      code,
      name: item.name,
      unitType: item.unitType,
      parentCode: item.parentCode,
    });
  }
  if (!jurisdictions.length) return catalogAgencyScopeOptions(local.releaseTag);
  return {
    releaseTag: local.releaseTag,
    jurisdictions,
    programsByJurisdiction,
  };
}

function jurisdictionSearchOrder(jurisdiction) {
  const normalized = normalizeJurisdictionCode(jurisdiction);
  if (!JURISDICTION_PACKAGES[normalized]) return [];
  const result = [];
  let cursor = normalized;
  while (cursor && !result.includes(cursor)) {
    result.push(cursor);
    cursor = JURISDICTION_PACKAGES[cursor]?.parentCode || null;
  }
  if (!result.includes('US')) result.push('US');
  return result;
}

export function detectRuleSourceConflict(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const hashes = new Set(
    rows.map(row =>
      typeof row.content_sha256 === 'string' && row.content_sha256.trim()
        ? row.content_sha256.trim()
        : JSON.stringify(row.record ?? null),
    ),
  );
  if (hashes.size <= 1) return null;
  return {
    conflictingCount: rows.length,
    jurisdictions: [...new Set(rows.map(r => r.jurisdiction).filter(Boolean))],
    hashes: [...hashes],
  };
}

async function fetchRuleRow(q, releaseTag, ruleId, jurisdiction) {
  const jurisdictionOrder = jurisdiction
    ? jurisdictionSearchOrder(jurisdiction)
    : null;
  if (jurisdiction && !jurisdictionOrder?.length) return null;

  const rows = jurisdiction
    ? await q(
        `select rule_id, jurisdiction, record, content_sha256
       from shared_rule_records
       where release_tag = $1 and (rule_id = $2 or former_ids ? $2)
         and jurisdiction = any($3::text[])
       order by case when rule_id = $2 then 0 else 1 end,
                array_position($3::text[], jurisdiction)
       limit 10`,
        [releaseTag, ruleId, jurisdictionOrder],
      )
    : await q(
        `select rule_id, jurisdiction, record, content_sha256
       from shared_rule_records
       where release_tag = $1 and (rule_id = $2 or former_ids ? $2)
       order by case when rule_id = $2 then 0 else 1 end,
                case when jurisdiction = 'US' then 0 else 1 end
       limit 10`,
        [releaseTag, ruleId],
      );
  if (!Array.isArray(rows) || !rows[0]) return null;
  const top = rows[0];
  const topExact = top.rule_id === ruleId;
  const topTierRows = rows.filter(
    row =>
      (row.rule_id === ruleId) === topExact &&
      row.jurisdiction === top.jurisdiction,
  );
  const conflict = detectRuleSourceConflict(topTierRows);
  if (conflict) {
    return {
      conflict: true,
      ruleId,
      jurisdiction: top.jurisdiction,
      ...conflict,
    };
  }
  return {...top, source: 'shared_release'};
}

export async function evaluateSharedRuleFromDb(
  q,
  {
    ruleId,
    jurisdiction = null,
    effectiveOn,
    facts = {},
    agencyKey,
    operation,
  } = {},
  solver = runZ3,
  env = process.env,
) {
  if (typeof ruleId !== 'string' || !ruleId.trim()) {
    return {errorStatus: 400, error: 'ruleId is required.'};
  }
  if (
    typeof agencyKey !== 'string' ||
    !/^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/.test(agencyKey)
  ) {
    return {
      errorStatus: 403,
      error: 'Rule evaluation requires an assigned agency.',
    };
  }
  if (
    jurisdiction &&
    !JURISDICTION_PACKAGES[normalizeJurisdictionCode(jurisdiction)]
  ) {
    return {errorStatus: 400, error: 'Choose a recognized jurisdiction code.'};
  }

  const local = await getLocalSharedRuleRelease(q);
  if (!local) {
    const origin = resolveRulesApiOrigin(env);
    if (!origin) {
      return {
        errorStatus: 503,
        error: 'Rules Jawn API is disabled in this environment.',
      };
    }
    try {
      const response = await fetch(
        `${origin}/v1/rules/${encodeURIComponent(ruleId.trim())}/evaluate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            facts,
            ...(effectiveOn ? {day: effectiveOn} : {}),
            verify: true,
          }),
          signal: AbortSignal.timeout(10000),
        },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        return {
          errorStatus: response.status,
          error:
            payload?.message ||
            payload?.error ||
            `Rules Jawn API could not evaluate rule "${ruleId}".`,
        };
      }
      const releaseVersion =
        response.headers.get('rules-release-version') || null;
      return {
        release: {
          releaseTag: releaseVersion,
          source: 'rules-jawn-api',
          apiOrigin: origin,
        },
        ruleSources: {[ruleId.trim()]: 'rules_jawn_api'},
        evaluation: payload,
      };
    } catch {
      return {
        errorStatus: 502,
        error: 'Could not reach the live Rules Jawn API.',
      };
    }
  }

  const loaded = new Map();
  const sources = {};
  const queue = [ruleId.trim()];
  const MAX_DEPTH_RULES = 64;

  while (queue.length > 0 && loaded.size < MAX_DEPTH_RULES) {
    const currentId = queue.shift();
    if (loaded.has(currentId)) continue;
    const row = await fetchRuleRow(
      q,
      local.releaseTag,
      currentId,
      jurisdiction,
    );
    if (!row) continue;
    if (row.conflict) {
      return {
        errorStatus: 409,
        code: 'RULE_SOURCE_CONFLICT',
        error: `Rule "${currentId}" has ${row.conflictingCount} conflicting active rule sources in jurisdiction ${row.jurisdiction || 'US'}; automated decision blocked pending staff review.`,
        details: {
          ruleId: currentId,
          jurisdiction: row.jurisdiction,
          conflictingHashes: row.hashes,
        },
      };
    }
    loaded.set(currentId, row.record);
    sources[currentId] = row.source;
    const refs = new Set();
    for (const version of row.record?.versions || []) {
      if (version?.logic) collectReferencedIds(version.logic, refs);
    }
    for (const refId of refs) {
      if (!loaded.has(refId)) queue.push(refId);
    }
  }

  const rootRecord = loaded.get(ruleId.trim());
  if (!rootRecord) {
    return {
      errorStatus: 404,
      error: `Rule "${ruleId}" was not found in release ${local.releaseTag}.`,
    };
  }

  const resolveRule = createRuleRecordResolver([...loaded.values()]);
  const evaluation = await evaluateRuleRecord(
    rootRecord,
    {effectiveOn, facts, resolveRule, operation},
    solver,
  );

  return {
    release: {
      releaseTag: local.releaseTag,
      commitSha: local.commitSha,
      source: 'local-db',
    },
    ruleSources: sources,
    evaluation,
  };
}
