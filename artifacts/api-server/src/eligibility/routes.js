// API routes for the 41-program neurosymbolic eligibility engine, agency-held administrative facts,
// ex parte renewals, and integrated VITA tax workflows.
import {audit} from '../partner-reporting/audit-log.js';
import {isStorableText} from '../partner-reporting/rules.js';
import {
  AGENCY_ADMIN_EXCLUSIONS,
  JURISDICTION_PACKAGES,
  RULE_PACKAGE_VERSION,
  findProgram,
  normalizeJurisdictionCode,
} from './program-catalog.js';
import {getAgencyFactSchemas} from './agency-fact-schemas.js';
import {
  addAgencyEligibilityFact,
  getEligibilityProfile,
  listAgencyEligibilityFacts,
  listCaseDeterminations,
  runExParteDetermination,
  upsertEligibilityProfile,
  validateAgencyFactInput,
  validateProfileInput,
} from './ex-parte-engine.js';
import {
  VITA_CERT_TIERS,
  calculateVitaReturn,
  createVitaReturn,
  generateVitaMefXml,
  listVitaCertifications,
  listVitaMefPayloads,
  listVitaReturns,
  listVitaTransmissions,
  qualityReviewVitaReturn,
  queueVitaReturnForEfile,
  recordVitaAcknowledgement,
  recordVitaCertification,
  recordVitaTransmission,
} from './vita-workflow.js';
import {
  closeVitaFilingSeason,
  previewVitaFilingSeason,
} from './vita-retention.js';
import {
  listStaffApplications,
  screenPublicEligibility,
  submitPublicApplication,
} from './public-applications.js';
import {
  filterJurisdictionsForScope,
  filterProgramsForScope,
  resolveInstanceScope,
  saveInstanceScope,
  validateJurisdictionAgainstScope,
  validateProgramAgainstScope,
} from './instance-scope.js';
import {
  evaluateSharedRuleFromDb,
  getActiveSharedRuleRelease,
  listSharedRuleRecords,
} from './shared-rule-store.js';

const json = (status, body) => ({status, body});

function decodeSegment(raw) {
  try {
    const v = decodeURIComponent(raw);
    return isStorableText(v) && v.length > 0 && v.length <= 100 ? v : null;
  } catch {
    return null;
  }
}

export async function publicEligibilityRoutes(req, q, rateCheck, env = {}) {
  if (
    req.method === 'GET' &&
    req.path === '/v1/eligibility/shared-rules/release'
  ) {
    const release = await getActiveSharedRuleRelease(q);
    if (!release) {
      return json(503, {
        success: false,
        error: 'No pinned shared rules release is loaded.',
      });
    }
    return json(200, {success: true, release});
  }
  if (req.method === 'GET' && req.path === '/v1/eligibility/programs') {
    const instanceScope = await resolveInstanceScope(q, env);
    const scopedPrograms = filterProgramsForScope(instanceScope);
    const scopedJurisdictions = filterJurisdictionsForScope(instanceScope);
    const sharedRulesRelease = await getActiveSharedRuleRelease(q);
    return json(200, {
      success: true,
      rulePackageVersion: RULE_PACKAGE_VERSION,
      sharedRulesRelease,
      instanceScope,
      programCount: scopedPrograms.length,
      programs: scopedPrograms.map(p => ({
        code: p.code,
        key: p.key,
        label: p.label,
        fullName: p.fullName,
        agency: p.agency,
        category: p.category,
        ruleEngine: p.ruleEngine,
        jurisdictionScope: p.jurisdictionScope || 'US',
        authority: p.authority,
        agencyFactSchemas: getAgencyFactSchemas(p.code),
      })),
      agencyWideFactSchemas: getAgencyFactSchemas(null),
      jurisdictions: scopedJurisdictions.map(j => ({
        code: j.code,
        name: j.name,
        unitType: j.unitType,
        parentCode: j.parentCode,
      })),
      agencyAdminExclusions: AGENCY_ADMIN_EXCLUSIONS,
      vitaCertificationTiers: VITA_CERT_TIERS,
    });
  }
  if (req.method === 'POST' && req.path === '/v1/public/eligibility-screen') {
    if (
      q &&
      rateCheck &&
      (await rateCheck(q, 'public-screen:' + req.ip)) > 30
    ) {
      return json(429, {
        success: false,
        error:
          'Too many screening requests from this address. Wait one minute.',
      });
    }
    const instanceScope = await resolveInstanceScope(q, env);
    const out = await screenPublicEligibility(
      req.body,
      undefined,
      instanceScope,
      q,
    );
    if (out.errorStatus)
      return json(out.errorStatus, {
        success: false,
        error: out.error,
        ...(out.details ? {details: out.details} : {}),
      });
    return json(200, {success: true, ...out});
  }
  if (req.method === 'POST' && req.path === '/v1/public/applications') {
    if (!q)
      return json(503, {
        success: false,
        error: 'The application service is not configured.',
      });
    if (rateCheck && (await rateCheck(q, 'public-app:' + req.ip)) > 15) {
      return json(429, {
        success: false,
        error:
          'Too many applications submitted from this address. Wait one minute.',
      });
    }
    const instanceScope = await resolveInstanceScope(q, env);
    const out = await submitPublicApplication(
      q,
      req.body,
      undefined,
      instanceScope,
    );
    if (out.errorStatus)
      return json(out.errorStatus, {
        success: false,
        error: out.error,
        ...(out.details ? {details: out.details} : {}),
      });
    return json(201, {success: true, application: out.application});
  }
  return null;
}

function hasProgramAccess(staff, programKey) {
  if (staff.role === 'admin') return true;
  return Array.isArray(staff.programs) && staff.programs.includes(programKey);
}

export async function staffEligibilityRoutes(q, req, staff, env = {}) {
  const {method, path} = req;

  if (path === '/v1/staff/instance-scope') {
    if (staff.role !== 'admin') {
      return json(403, {
        success: false,
        error: 'Only an admin can manage agency jurisdiction scope.',
      });
    }
    if (method === 'GET') {
      const instanceScope = await resolveInstanceScope(q, env);
      return json(200, {
        success: true,
        instanceScope,
        allJurisdictions: Object.values(JURISDICTION_PACKAGES).map(j => ({
          code: j.code,
          name: j.name,
          unitType: j.unitType,
          parentCode: j.parentCode,
        })),
      });
    }
    if (method === 'PUT' || method === 'POST') {
      if (env.AGENCY_KEY) {
        return json(403, {
          success: false,
          error:
            'Agency jurisdiction, programs and branding are managed by platform administrators.',
        });
      }
      const out = await saveInstanceScope(q, req.body, env);
      if (out.errorStatus)
        return json(out.errorStatus, {
          success: false,
          error: out.error,
          ...(out.details ? {details: out.details} : {}),
        });
      await audit(q, 'staff:' + staff.username, 'INSTANCE_SCOPE_UPDATED', {
        jurisdictionCode: out.scope.jurisdictionCode,
        agencyName: out.scope.agencyName,
        enabledProgramCount: out.scope.enabledPrograms
          ? out.scope.enabledPrograms.length
          : null,
      });
      return json(200, {success: true, instanceScope: out.scope});
    }
  }

  if (method === 'GET' && path === '/v1/staff/applications') {
    const applications = await listStaffApplications(q, staff);
    return json(200, {success: true, applications});
  }

  // Case eligibility profile
  let m = path.match(/^\/v1\/staff\/cases\/([^/]+)\/eligibility-profile$/);
  if (m) {
    const caseId = decodeSegment(m[1]);
    if (!caseId) return json(400, {success: false, error: 'Invalid case id.'});
    if (method === 'GET') {
      const profile = await getEligibilityProfile(q, caseId);
      return json(200, {success: true, caseId, profile});
    }
    if (method === 'PUT' || method === 'POST') {
      const problems = validateProfileInput(req.body);
      if (problems.length)
        return json(422, {
          success: false,
          error: problems[0],
          details: problems,
        });
      const instanceScope = await resolveInstanceScope(q, env);
      const jProblem = validateJurisdictionAgainstScope(
        instanceScope,
        req.body?.jurisdictionCode,
      );
      if (jProblem) return json(422, {success: false, error: jProblem});
      const profile = await upsertEligibilityProfile(
        q,
        caseId,
        req.body,
        'staff:' + staff.username,
      );
      return json(200, {success: true, profile});
    }
  }

  // Agency-held eligibility facts and administrative exclusions
  m = path.match(/^\/v1\/staff\/cases\/([^/]+)\/agency-facts$/);
  if (m) {
    const caseId = decodeSegment(m[1]);
    if (!caseId) return json(400, {success: false, error: 'Invalid case id.'});
    if (method === 'GET') {
      const facts = await listAgencyEligibilityFacts(
        q,
        caseId,
        staff.role === 'admin' ? null : staff.programs,
      );
      return json(200, {success: true, caseId, facts});
    }
    if (method === 'POST') {
      const problems = validateAgencyFactInput(req.body);
      if (problems.length)
        return json(422, {
          success: false,
          error: problems[0],
          details: problems,
        });
      const prog = req.body.programCode
        ? findProgram(req.body.programCode)
        : null;
      if (prog && !hasProgramAccess(staff, prog.key)) {
        await audit(q, 'staff:' + staff.username, 'ACCESS_REFUSED', {
          caseId,
          program: prog.key,
          reason: 'no program access',
        });
        return json(403, {
          success: false,
          error: `You do not have access to ${prog.code}. Ask an admin.`,
        });
      }
      const fact = await addAgencyEligibilityFact(
        q,
        caseId,
        req.body,
        'staff:' + staff.username,
      );
      return json(201, {success: true, fact});
    }
  }

  // Run Z3 ex parte renewal / eligibility determination
  m = path.match(/^\/v1\/staff\/cases\/([^/]+)\/ex-parte-renewal$/);
  if (m && method === 'POST') {
    const caseId = decodeSegment(m[1]);
    if (!caseId) return json(400, {success: false, error: 'Invalid case id.'});
    const b = req.body || {};
    const prog = findProgram(b.programCode || 'MEDICAID');
    if (!prog) {
      return json(422, {
        success: false,
        error: `Unknown programCode "${b.programCode}". See /v1/eligibility/programs.`,
      });
    }
    if (!hasProgramAccess(staff, prog.key)) {
      await audit(q, 'staff:' + staff.username, 'ACCESS_REFUSED', {
        caseId,
        program: prog.key,
        reason: 'no program access',
      });
      return json(403, {
        success: false,
        error: `You do not have access to ${prog.code}. Ask an admin.`,
      });
    }
    const instanceScope = await resolveInstanceScope(q, env);
    if (instanceScope.locked) {
      if (b.jurisdictionCode) {
        const jProblem = validateJurisdictionAgainstScope(
          instanceScope,
          b.jurisdictionCode,
        );
        if (jProblem) return json(422, {success: false, error: jProblem});
      }
      const pProblem = validateProgramAgainstScope(
        instanceScope,
        prog.code,
        b.jurisdictionCode || null,
      );
      if (pProblem) return json(422, {success: false, error: pProblem});
    }
    const res = await runExParteDetermination(q, {
      caseId,
      programCode: prog.code,
      pathwayOverride: b.pathway,
      jurisdictionOverride: b.jurisdictionCode,
      effectiveOn: b.effectiveOn,
      actor: 'staff:' + staff.username,
    });
    if (res.errorStatus)
      return json(res.errorStatus, {success: false, error: res.error});
    return json(200, {
      success: true,
      determination: res.determination,
      adminExclusions: res.adminExclusions || [],
    });
  }

  // List case determinations (program-isolated)
  m = path.match(/^\/v1\/staff\/cases\/([^/]+)\/determinations$/);
  if (m && method === 'GET') {
    const caseId = decodeSegment(m[1]);
    if (!caseId) return json(400, {success: false, error: 'Invalid case id.'});
    const determinations = await listCaseDeterminations(
      q,
      caseId,
      staff.role === 'admin' ? null : staff.programs,
    );
    return json(200, {success: true, caseId, determinations});
  }

  // VITA tax workflows (requires vita program access or admin/vita staff role)
  if (path.startsWith('/v1/staff/vita/')) {
    const vitaAllowed =
      staff.role === 'admin' ||
      [
        'vita_preparer',
        'vita_quality_reviewer',
        'vita_site_coordinator',
      ].includes(staff.role) ||
      hasProgramAccess(staff, 'vita');
    if (!vitaAllowed) {
      await audit(q, 'staff:' + staff.username, 'ACCESS_REFUSED', {
        path,
        reason: 'no vita access',
      });
      return json(403, {
        success: false,
        error: 'You do not have access to VITA tax workflows. Ask an admin.',
      });
    }

    m = path.match(
      /^\/v1\/staff\/vita\/retention\/seasons\/([^/]+)(?:\/(close))?$/,
    );
    if (m) {
      const year = decodeSegment(m[1]);
      if (!year) return json(400, {success: false, error: 'Invalid tax year.'});
      if (method === 'GET' && !m[2]) {
        const out = await previewVitaFilingSeason(q, year);
        if (out.errorStatus) {
          return json(out.errorStatus, {success: false, error: out.error});
        }
        return json(200, {success: true, ...out});
      }
      if (method === 'POST' && m[2] === 'close') {
        if (!['admin', 'vita_site_coordinator'].includes(staff.role)) {
          return json(403, {
            success: false,
            error:
              'Only an admin or VITA site coordinator can close a filing season.',
          });
        }
        const out = await closeVitaFilingSeason(
          q,
          year,
          req.body,
          'staff:' + staff.username,
        );
        if (out.errorStatus) {
          return json(out.errorStatus, {
            success: false,
            code: out.code,
            error: out.error,
            ...(out.counts ? {counts: out.counts} : {}),
            ...(out.closedAt ? {closedAt: out.closedAt} : {}),
          });
        }
        return json(200, {success: true, ...out});
      }
    }

    if (path === '/v1/staff/vita/certifications') {
      if (method === 'GET')
        return json(200, {
          success: true,
          certifications: await listVitaCertifications(q),
        });
      if (method === 'POST') {
        if (!['admin', 'vita_site_coordinator'].includes(staff.role)) {
          return json(403, {
            success: false,
            error:
              'Only an admin or VITA site coordinator can record IRS certifications.',
          });
        }
        const out = await recordVitaCertification(
          q,
          req.body,
          'staff:' + staff.username,
        );
        if (out.errorStatus)
          return json(out.errorStatus, {success: false, error: out.error});
        return json(201, {success: true, certification: out.certification});
      }
    }

    if (path === '/v1/staff/vita/returns') {
      if (method === 'GET')
        return json(200, {success: true, returns: await listVitaReturns(q)});
      if (method === 'POST') {
        const out = await createVitaReturn(q, req.body, staff);
        if (out.errorStatus)
          return json(out.errorStatus, {
            success: false,
            code: out.code,
            error: out.error,
          });
        return json(201, {success: true, taxReturn: out.taxReturn});
      }
    }

    m = path.match(
      /^\/v1\/staff\/vita\/returns\/([^/]+)\/(calculate|quality-review|queue-efile)$/,
    );
    if (m && method === 'POST') {
      const idRaw = decodeSegment(m[1]);
      if (!idRaw)
        return json(400, {success: false, error: 'Invalid return id.'});
      let out;
      if (m[2] === 'calculate')
        out = await calculateVitaReturn(q, idRaw, staff);
      else if (m[2] === 'quality-review')
        out = await qualityReviewVitaReturn(q, idRaw, req.body, staff);
      else out = await queueVitaReturnForEfile(q, idRaw, req.body, staff);
      if (out.errorStatus) {
        return json(out.errorStatus, {
          success: false,
          code: out.code,
          error: out.error,
          ...(out.details ? {details: out.details} : {}),
          ...(out.decisionEvidence
            ? {decisionEvidence: out.decisionEvidence}
            : {}),
        });
      }
      return json(200, {success: true, taxReturn: out.taxReturn});
    }

    m = path.match(/^\/v1\/staff\/vita\/returns\/([^/]+)\/mef-xml$/);
    if (m) {
      const idRaw = decodeSegment(m[1]);
      if (!idRaw)
        return json(400, {success: false, error: 'Invalid return id.'});
      if (method === 'GET') {
        const out = await listVitaMefPayloads(q, idRaw);
        if (out.errorStatus)
          return json(out.errorStatus, {
            success: false,
            code: out.code,
            error: out.error,
          });
        return json(200, {success: true, payloads: out.payloads});
      }
      if (method === 'POST') {
        const out = await generateVitaMefXml(q, idRaw, req.body, staff, env);
        if (out.errorStatus)
          return json(out.errorStatus, {
            success: false,
            code: out.code,
            error: out.error,
            ...(out.details ? {details: out.details} : {}),
          });
        return json(201, {
          success: true,
          taxReturn: out.taxReturn,
          payloads: out.payloads,
        });
      }
    }

    m = path.match(/^\/v1\/staff\/vita\/returns\/([^/]+)\/transmissions$/);
    if (m) {
      const idRaw = decodeSegment(m[1]);
      if (!idRaw)
        return json(400, {success: false, error: 'Invalid return id.'});
      if (method === 'GET') {
        const out = await listVitaTransmissions(q, idRaw);
        if (out.errorStatus)
          return json(out.errorStatus, {
            success: false,
            code: out.code,
            error: out.error,
          });
        return json(200, {success: true, transmissions: out.transmissions});
      }
      if (method === 'POST') {
        const out = await recordVitaTransmission(q, idRaw, req.body, staff);
        if (out.errorStatus)
          return json(out.errorStatus, {
            success: false,
            code: out.code,
            error: out.error,
          });
        return json(201, {
          success: true,
          taxReturn: out.taxReturn,
          transmission: out.transmission,
        });
      }
    }

    m = path.match(/^\/v1\/staff\/vita\/returns\/([^/]+)\/acknowledgements$/);
    if (m && method === 'POST') {
      const idRaw = decodeSegment(m[1]);
      if (!idRaw)
        return json(400, {success: false, error: 'Invalid return id.'});
      const out = await recordVitaAcknowledgement(q, idRaw, req.body, staff);
      if (out.errorStatus)
        return json(out.errorStatus, {
          success: false,
          code: out.code,
          error: out.error,
        });
      return json(200, {
        success: true,
        taxReturn: out.taxReturn,
        transmission: out.transmission,
      });
    }
  }

  if (path === '/v1/staff/shared-rules/evaluate' && method === 'POST') {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const out = await evaluateSharedRuleFromDb(q, {
      ruleId: body.ruleId,
      jurisdiction: body.jurisdiction || null,
      effectiveOn: body.effectiveOn,
      facts: body.facts || {},
      agencyKey: staff.agency_key,
    });
    if (out.errorStatus) {
      return json(out.errorStatus, {success: false, error: out.error});
    }
    await audit(q, 'staff:' + staff.username, 'SHARED_RULE_EVALUATED', {
      ruleId: body.ruleId,
      releaseTag: out.release.releaseTag,
      status: out.evaluation.status,
    });
    return json(200, {success: true, ...out});
  }

  if (path === '/v1/staff/shared-rules/catalog' && method === 'GET') {
    if (staff.role !== 'admin') {
      return json(403, {
        success: false,
        error: 'Only an agency administrator can review shared rule records.',
      });
    }
    const instanceScope = await resolveInstanceScope(q, env);
    const requestedJurisdiction =
      typeof req.query?.jurisdiction === 'string' &&
      req.query.jurisdiction.trim()
        ? normalizeJurisdictionCode(req.query.jurisdiction)
        : instanceScope.jurisdictionCode;
    if (
      !instanceScope.jurisdictionCode ||
      requestedJurisdiction !== instanceScope.jurisdictionCode
    ) {
      return json(422, {
        success: false,
        error:
          'Choose this agency’s configured jurisdiction to review its applicable shared rules.',
      });
    }
    const result = await listSharedRuleRecords(q, requestedJurisdiction);
    if (result.errorStatus)
      return json(result.errorStatus, {success: false, error: result.error});
    return json(200, {
      success: true,
      releaseTag: result.releaseTag,
      records: result.records.map(record => ({
        ruleId: record.rule_id,
        jurisdiction: record.jurisdiction,
        program: record.program,
        kind: record.kind,
        unit: record.unit,
        record: record.record,
        contentSha256: record.content_sha256,
      })),
    });
  }

  return null;
}
