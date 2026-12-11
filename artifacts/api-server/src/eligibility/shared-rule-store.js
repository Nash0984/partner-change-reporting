import crypto from 'node:crypto';
import pinnedRelease from './shared-rules-release.json' with {type: 'json'};
import {
  createRuleRecordResolver,
  evaluateRuleRecord,
} from './rule-record-engine.js';
import {SHARED_RULE_RELEASES_SCHEMA} from './shared-rule-schema.js';
import {runZ3} from './z3-engine.js';

export {SHARED_RULE_RELEASES_SCHEMA};

export const PINNED_SHARED_RULES_RELEASE = Object.freeze(pinnedRelease);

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

export async function getActiveSharedRuleRelease(q) {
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
      pinnedTag: PINNED_SHARED_RULES_RELEASE.releaseTag,
      matchesPinned:
        row.release_tag === PINNED_SHARED_RULES_RELEASE.releaseTag &&
        row.commit_sha === PINNED_SHARED_RULES_RELEASE.commitSha,
    };
  } catch {
    return null;
  }
}

async function fetchRuleRow(q, releaseTag, ruleId, jurisdiction, agencyKey) {
  if (agencyKey) {
    const overrides = jurisdiction
      ? await q(
          `select rule_id, jurisdiction, record, content_sha256
         from agency_rule_overrides
         where agency_key = $1 and rule_id = $2 and status = 'active'
           and (jurisdiction = $3 or jurisdiction = 'US')
         order by case when jurisdiction = $3 then 0 else 1 end
         limit 1`,
          [agencyKey, ruleId, jurisdiction],
        )
      : await q(
          `select rule_id, jurisdiction, record, content_sha256
         from agency_rule_overrides
         where agency_key = $1 and rule_id = $2 and status = 'active'
         order by case when jurisdiction = 'US' then 0 else 1 end
         limit 1`,
          [agencyKey, ruleId],
        );
    if (Array.isArray(overrides) && overrides[0]) {
      return {...overrides[0], source: 'agency_override'};
    }
  }

  const rows = jurisdiction
    ? await q(
        `select rule_id, jurisdiction, record, content_sha256
       from shared_rule_records
       where release_tag = $1 and (rule_id = $2 or former_ids ? $2)
         and (jurisdiction = $3 or jurisdiction = 'US')
       order by case when rule_id = $2 then 0 else 1 end,
                case when jurisdiction = $3 then 0 else 1 end
       limit 1`,
        [releaseTag, ruleId, jurisdiction],
      )
    : await q(
        `select rule_id, jurisdiction, record, content_sha256
       from shared_rule_records
       where release_tag = $1 and (rule_id = $2 or former_ids ? $2)
       order by case when rule_id = $2 then 0 else 1 end,
                case when jurisdiction = 'US' then 0 else 1 end
       limit 1`,
        [releaseTag, ruleId],
      );
  if (!Array.isArray(rows) || !rows[0]) return null;
  return {...rows[0], source: 'shared_release'};
}

export async function evaluateSharedRuleFromDb(
  q,
  {
    ruleId,
    jurisdiction = null,
    effectiveOn,
    facts = {},
    agencyKey = 'default',
    operation,
  } = {},
  solver = runZ3,
) {
  if (typeof ruleId !== 'string' || !ruleId.trim()) {
    return {errorStatus: 400, error: 'ruleId is required.'};
  }
  const release = await getActiveSharedRuleRelease(q);
  if (!release) {
    return {
      errorStatus: 503,
      error: 'No pinned shared rules release is loaded in PostgreSQL yet.',
    };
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
      release.releaseTag,
      currentId,
      jurisdiction,
      agencyKey,
    );
    if (!row) continue;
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
      error: `Rule "${ruleId}" was not found in release ${release.releaseTag}.`,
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
      releaseTag: release.releaseTag,
      commitSha: release.commitSha,
      matchesPinned: release.matchesPinned,
    },
    ruleSources: sources,
    evaluation,
  };
}

export async function saveAgencyRuleOverride(
  q,
  {agencyKey = 'default', ruleId, jurisdiction, record, updatedBy},
) {
  const release = await getActiveSharedRuleRelease(q);
  if (!release) {
    return {
      errorStatus: 503,
      error: 'No active shared rules release is loaded.',
    };
  }
  if (record?.format !== 'rule-record/1' || record.id !== ruleId) {
    return {
      errorStatus: 400,
      error: 'Override record must be a valid rule-record/1 matching ruleId.',
    };
  }
  const contentSha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(record), 'utf8')
    .digest('hex');

  const rows = await q(
    `insert into agency_rule_overrides
       (agency_key, rule_id, jurisdiction, base_release_tag, record, content_sha256, status, updated_by, updated_at)
     values ($1, $2, $3, $4, $5::jsonb, $6, 'active', $7, now())
     on conflict (agency_key, rule_id, jurisdiction)
     do update set
       base_release_tag = excluded.base_release_tag,
       record = excluded.record,
       content_sha256 = excluded.content_sha256,
       status = 'active',
       updated_by = excluded.updated_by,
       updated_at = now()
     returning id, agency_key, rule_id, jurisdiction, base_release_tag, content_sha256, status, updated_by, updated_at`,
    [
      agencyKey,
      ruleId,
      jurisdiction,
      release.releaseTag,
      JSON.stringify(record),
      contentSha256,
      updatedBy,
    ],
  );
  return {override: rows[0]};
}
