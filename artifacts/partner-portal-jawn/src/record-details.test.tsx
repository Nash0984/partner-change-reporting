import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {nameInWords, RecordDetails} from './components/RecordDetails';

void describe('saved records in words', () => {
  void it('field names become words', () => {
    assert.equal(
      nameInWords('certifyingOfficialName'),
      'Certifying official name',
    );
    assert.equal(nameInWords('snap_limit_dollars'), 'SNAP limit dollars');
    assert.equal(nameInWords('caseId'), 'Case number');
  });

  void it('a saved record shows as names and values, never as JSON', () => {
    const html = renderToStaticMarkup(
      <RecordDetails
        record={{
          activityTypeCode: 'CSR',
          activityStartDate: '2026-11-01',
          paid: false,
          programs: ['SNAP', 'MEDICAID'],
          change: {from: null, to: 80},
          applicationKind: 'multi_benefit',
        }}
        words={{activityTypeCode: 'Community service'}}
      />,
    );
    for (const words of [
      'Community service',
      'Nov 1, 2026',
      'No',
      'SNAP, MEDICAID',
      'Not recorded',
      '80',
      'Multi benefit',
    ])
      assert.ok(html.includes(`>${words}<`), words);
    assert.doesNotMatch(html, /[{}[\]]|CSR/);
  });

  void it('an empty record says so', () => {
    assert.match(
      renderToStaticMarkup(<RecordDetails record={{}} />),
      /Nothing else was recorded/,
    );
  });
});
