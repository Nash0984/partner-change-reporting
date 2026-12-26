// What each program does for a person, in a few plain words. Programs with no entry show their full name.
const HELPS_WITH: Record<string, {name: string; helps: string}> = {
  SNAP: {name: 'SNAP', helps: 'Money each month to buy food'},
  MEDICAID: {name: 'Medicaid', helps: 'Free or low-cost health coverage'},
  CHIP: {name: 'CHIP', helps: 'Low-cost health coverage for children'},
  WIC: {
    name: 'WIC',
    helps: 'Healthy food and support in pregnancy and for young children',
  },
  NSLP: {name: 'School meals', helps: 'Free or low-cost meals at school'},
  LIHEAP: {
    name: 'LIHEAP',
    helps: 'Help paying to heat or cool your home',
  },
  LIFELINE: {
    name: 'Lifeline',
    helps: 'Money off a phone or internet bill each month',
  },
  TANF: {name: 'TANF', helps: 'Cash help for families with children'},
  SSI: {
    name: 'SSI',
    helps:
      'Monthly payments for people who are 65 or older, blind or disabled and have little income',
  },
};

export function programWords(program: {
  code: string;
  label: string;
  fullName: string;
}): {name: string; helps: string} {
  return (
    HELPS_WITH[program.code] ?? {name: program.label, helps: program.fullName}
  );
}
