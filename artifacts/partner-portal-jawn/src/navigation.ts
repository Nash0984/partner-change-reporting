// Which staff pages each account can open, and how the staff menu groups them. The server checks every request itself;
// this decides only what the menu offers and what a page address opens.

export type NavUser = {
  role: string;
  programs: string[];
};

export type NavItem = {
  href: string;
  label: string;
};

export type NavGroup = {
  title: string;
  items: NavItem[];
};

type StaffPage = NavItem & {
  open: (user: NavUser) => boolean;
};

export function isPlatformRole(role: string | null | undefined): boolean {
  return role === 'platform_admin' || role === 'platform_operator';
}

const anyone = () => true;
const agencyStaff = (user: NavUser) => !isPlatformRole(user.role);
const roles =
  (...allowed: string[]) =>
  (user: NavUser) =>
    allowed.includes(user.role);
const hasProgram =
  (...programs: string[]) =>
  (user: NavUser) =>
    agencyStaff(user) &&
    programs.some(program => user.programs.includes(program));
const hasVita = (user: NavUser) =>
  hasProgram('vita')(user) ||
  roles(
    'admin',
    'vita_preparer',
    'vita_quality_reviewer',
    'vita_site_coordinator',
  )(user);

/** The pages about one case. They share one case number, so staff type it once. */
const CASE_PAGES: readonly StaffPage[] = [
  {
    href: '/staff/monthly-results',
    label: 'Hours and notices',
    open: agencyStaff,
  },
  {href: '/staff/eligibility', label: 'Eligibility', open: agencyStaff},
  {href: '/staff/ex-parte', label: 'Renewal', open: agencyStaff},
  {
    href: '/staff/correspondence',
    label: 'Mail',
    open: user => user.role === 'admin' || hasProgram('snap', 'medicaid')(user),
  },
  {
    href: '/staff/ledger',
    label: 'SNAP changes',
    open: hasProgram('snap'),
  },
  {href: '/staff/consents', label: 'Sharing and codes', open: agencyStaff},
];

const MENU: readonly {title: string; pages: readonly StaffPage[]}[] = [
  {
    title: 'Your work',
    pages: [
      {href: '/staff/queue', label: 'Review reports', open: agencyStaff},
      {href: '/staff/applications', label: 'Applications', open: agencyStaff},
      {href: '/staff/monthly-results', label: 'Find a case', open: agencyStaff},
    ],
  },
  {
    title: 'Free tax help',
    pages: [
      {href: '/staff/vita/returns', label: 'Tax returns', open: hasVita},
      {href: '/staff/vita-efile', label: 'E-file', open: hasVita},
      {
        href: '/staff/vita/certifications',
        label: 'Volunteer certifications',
        open: hasVita,
      },
      {
        href: '/staff/tax-rules',
        label: 'Tax rules',
        open: roles('admin', 'vita_site_coordinator'),
      },
    ],
  },
  {
    title: 'Agency',
    pages: [
      {href: '/staff/partners', label: 'Partners', open: roles('admin')},
      {href: '/staff/accounts', label: 'Staff accounts', open: roles('admin')},
      {href: '/staff/audit', label: 'Audit log', open: roles('admin')},
    ],
  },
  {
    title: 'Platform',
    pages: [
      {
        href: '/staff/platform-health',
        label: 'Service health',
        open: roles('admin', 'platform_admin', 'platform_operator'),
      },
      {
        href: '/staff/platform-health/agencies',
        label: 'Agencies',
        open: roles('admin', 'platform_admin'),
      },
      {
        href: '/staff/platform-health/accounts',
        label: 'Platform accounts',
        open: roles('admin', 'platform_admin'),
      },
      {
        href: '/staff/platform-health/audit',
        label: 'Platform audit log',
        open: roles('admin', 'platform_admin'),
      },
    ],
  },
  {
    title: 'Your account',
    pages: [{href: '/staff/security', label: 'Sign-in security', open: anyone}],
  },
];

const ALL_PAGES = [...MENU.flatMap(({pages}) => pages), ...CASE_PAGES];

const openTo = (user: NavUser, pages: readonly StaffPage[]): NavItem[] =>
  pages.filter(page => page.open(user)).map(({href, label}) => ({href, label}));

export const getStaffMenu = (user: NavUser): NavGroup[] =>
  MENU.map(({title, pages}) => ({title, items: openTo(user, pages)})).filter(
    ({items}) => items.length > 0,
  );

export const getCasePages = (user: NavUser): NavItem[] =>
  openTo(user, CASE_PAGES);

/** Null for an address that is not a staff page. */
export function mayOpen(user: NavUser, href: string): boolean | null {
  const page = ALL_PAGES.find(item => item.href === href);
  return page ? page.open(user) : null;
}

export const homeFor = (user: NavUser) =>
  isPlatformRole(user.role) ? '/staff/platform-health' : '/staff/queue';
