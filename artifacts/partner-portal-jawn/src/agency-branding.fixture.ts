import type {EligibilityCatalogResponse} from './api';

/** Test-only agency data; never read by the application or deployment config. */
export function agencyBrandingFixture(
  overrides: Partial<
    NonNullable<EligibilityCatalogResponse['instanceScope']>
  > = {},
): EligibilityCatalogResponse {
  return {
    success: true,
    rulePackageVersion: 'ui-test-fixture',
    instanceScope: {
      agencyKey: 'ui-test-agency',
      agencyName: 'UI Test Agency',
      themeId: 'cfa',
      demonstration: true,
      jurisdictionCode: 'UI-TEST-COUNTY',
      jurisdictionName: 'UI Test County',
      enabledPrograms: [],
      locked: true,
      lockedByEnv: true,
      ...overrides,
    },
    farmWorkQuestion: null,
    hearingRights: [],
    programCount: 0,
    programs: [],
    agencyWideFactSchemas: [],
    jurisdictions: [
      {
        code: 'UI-TEST-COUNTY',
        name: 'UI Test County',
        unitType: 'county',
        parentCode: null,
      },
    ],
    agencyAdminExclusions: [],
    vitaCertificationTiers: [],
  };
}
