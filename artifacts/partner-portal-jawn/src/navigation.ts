export type NavIconId =
  | 'activity'
  | 'award'
  | 'bookOpen'
  | 'building'
  | 'calculator'
  | 'clipboardList'
  | 'fileCheck'
  | 'fileClock'
  | 'fileCode'
  | 'filePlus'
  | 'fingerprint'
  | 'keyRound'
  | 'logIn'
  | 'mail'
  | 'scale'
  | 'shieldCheck'
  | 'users';

export type NavUser = {
  role: string;
  programs: string[];
};

export type WorkspaceNavItem = {
  href: string;
  label: string;
  iconId: NavIconId;
};

type NavRule = WorkspaceNavItem & {
  visibility:
    | 'public'
    | 'signed_out_only'
    | 'agency_staff'
    | 'agency_benefit_program'
    | 'agency_admin'
    | 'agency_vita'
    | 'signed_in_all'
    | 'roles';
  roles?: readonly string[];
};

export function isPlatformRole(role: string | null | undefined): boolean {
  return role === 'platform_admin' || role === 'platform_operator';
}

function hasVitaAccess(user: NavUser): boolean {
  return (
    user.role === 'admin' ||
    user.role === 'vita_preparer' ||
    user.role === 'vita_quality_reviewer' ||
    user.role === 'vita_site_coordinator' ||
    user.programs.includes('vita')
  );
}

const WORKSPACE_NAV_RULES: readonly NavRule[] = [
  {
    href: '/staff/queue',
    label: 'Staff sign in',
    iconId: 'logIn',
    visibility: 'signed_out_only',
  },
  {
    href: '/apply',
    label: 'Apply for benefits',
    iconId: 'filePlus',
    visibility: 'public',
  },
  {
    href: '/consent',
    label: 'Resident sharing & status',
    iconId: 'fingerprint',
    visibility: 'public',
  },
  {
    href: '/staff/queue',
    label: 'Review reports',
    iconId: 'clipboardList',
    visibility: 'agency_staff',
  },
  {
    href: '/staff/ledger',
    label: 'Case ledger',
    iconId: 'activity',
    visibility: 'agency_staff',
  },
  {
    href: '/staff/monthly-results',
    label: 'Monthly results',
    iconId: 'bookOpen',
    visibility: 'agency_staff',
  },
  {
    href: '/staff/correspondence',
    label: 'Case correspondence',
    iconId: 'mail',
    visibility: 'agency_benefit_program',
  },
  {
    href: '/staff/eligibility',
    label: 'Eligibility screening',
    iconId: 'scale',
    visibility: 'agency_staff',
  },
  {
    href: '/staff/ex-parte',
    label: 'Ex parte renewals',
    iconId: 'fileCheck',
    visibility: 'agency_staff',
  },
  {
    href: '/staff/tax-rules',
    label: 'Tax & policy rules',
    iconId: 'shieldCheck',
    visibility: 'roles',
    roles: ['admin', 'vita_site_coordinator'],
  },
  {
    href: '/staff/vita-efile',
    label: 'VITA e-file',
    iconId: 'fileCode',
    visibility: 'agency_vita',
  },
  {
    href: '/staff/consents',
    label: 'Consents and codes',
    iconId: 'fingerprint',
    visibility: 'agency_staff',
  },
  {
    href: '/staff/vita/returns',
    label: 'VITA tax returns',
    iconId: 'calculator',
    visibility: 'agency_vita',
  },
  {
    href: '/staff/vita/certifications',
    label: 'IRS certifications',
    iconId: 'award',
    visibility: 'agency_vita',
  },
  {
    href: '/staff/audit',
    label: 'Audit log',
    iconId: 'fileClock',
    visibility: 'agency_admin',
  },
  {
    href: '/staff/partners',
    label: 'Partners and keys',
    iconId: 'keyRound',
    visibility: 'agency_admin',
  },
  {
    href: '/staff/accounts',
    label: 'Staff accounts',
    iconId: 'users',
    visibility: 'agency_admin',
  },
  {
    href: '/staff/platform-health',
    label: 'Platform health',
    iconId: 'activity',
    visibility: 'roles',
    roles: ['admin', 'platform_admin', 'platform_operator'],
  },
  {
    href: '/staff/platform-health/accounts',
    label: 'Platform accounts',
    iconId: 'users',
    visibility: 'roles',
    roles: ['admin', 'platform_admin'],
  },
  {
    href: '/staff/platform-health/audit',
    label: 'Platform audit',
    iconId: 'fileClock',
    visibility: 'roles',
    roles: ['admin', 'platform_admin'],
  },
  {
    href: '/staff/platform-health/agencies',
    label: 'Agencies',
    iconId: 'building',
    visibility: 'roles',
    roles: ['admin', 'platform_admin'],
  },
  {
    href: '/staff/security',
    label: 'Sign-in security',
    iconId: 'shieldCheck',
    visibility: 'signed_in_all',
  },
  {
    href: '/developer/api',
    label: 'API directory',
    iconId: 'shieldCheck',
    visibility: 'public',
  },
];

export function getWorkspaceNavItems(user: NavUser | null): WorkspaceNavItem[] {
  const platformRole = isPlatformRole(user?.role);
  return WORKSPACE_NAV_RULES.filter(item => {
    switch (item.visibility) {
      case 'public':
        return true;
      case 'signed_out_only':
        return !user;
      case 'signed_in_all':
        return Boolean(user);
      case 'agency_staff':
        return Boolean(user && !platformRole);
      case 'agency_admin':
        return user?.role === 'admin';
      case 'agency_vita':
        return Boolean(user && !platformRole && hasVitaAccess(user));
      case 'agency_benefit_program':
        return Boolean(
          user &&
          !platformRole &&
          (user.role === 'admin' ||
            user.programs.some(
              program => program === 'snap' || program === 'medicaid',
            )),
        );
      case 'roles':
        return Boolean(user && item.roles?.includes(user.role));
    }
  }).map(({href, label, iconId}) => ({href, label, iconId}));
}
