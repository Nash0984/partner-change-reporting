// The words the free tax help pages share.
import type {
  VitaCertificationTier,
  VitaFilingStatus,
  VitaReturnStatus,
} from '../api';

export const FILING_STATUSES: Record<VitaFilingStatus, string> = {
  single: 'Single',
  married_joint: 'Married filing jointly',
  married_separate: 'Married filing separately',
  head_of_household: 'Head of household',
};

export const CERTIFICATION_TIERS: Record<VitaCertificationTier, string> = {
  basic: 'Basic',
  advanced: 'Advanced',
  military: 'Military',
  international: 'International',
  hsa: 'Health savings account (HSA)',
  puerto_rico: 'Puerto Rico',
  foreign_student: 'Foreign student',
};

type Step = {label: string; tone?: string; next: string};
const STEPS: Record<string, Step> = {
  draft: {label: 'Started', tone: 'pending', next: 'Calculate the return'},
  calculated: {
    label: 'Needs a quality review',
    tone: 'pending',
    next: 'Someone who did not prepare it reviews it',
  },
  quality_reviewed: {
    label: 'Ready to queue',
    tone: 'pending',
    next: 'Record the taxpayer’s signature and queue it',
  },
  queued_efile: {
    label: 'Queued for e-file',
    tone: 'approved',
    next: 'Follow it on the E-file page',
  },
  transmitted: {
    label: 'Sent',
    tone: 'approved',
    next: 'Wait for the answer, then record it on the E-file page',
  },
  accepted: {label: 'Accepted', tone: 'approved', next: 'Nothing more to do'},
  rejected: {
    label: 'Rejected',
    tone: 'returned',
    next: 'Read the reason on the E-file page, and fix the return',
  },
};

export const returnStep = (status: VitaReturnStatus | string): Step =>
  STEPS[status] ?? {label: String(status), next: 'Open the return'};
