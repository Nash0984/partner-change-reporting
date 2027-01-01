// Audit entries as a table: when, what happened in a sentence, and who. The kept values open under the sentence.
import {Facts} from '../components';
import {formatDateTime, safeText} from '../useRemote';
import {ListTable} from './AdminParts';
import {
  auditActor,
  auditFacts,
  auditSentence,
  type AuditEntry,
} from './auditWords';

export function AuditEntries({
  entries,
  testId,
}: {
  entries: AuditEntry[];
  testId?: string;
}) {
  return (
    <ListTable
      label="Audit entries, newest first"
      columns={['When', 'What happened', 'Who']}
      testId={testId}
    >
      {entries.map((entry, index) => {
        const id = safeText(entry.id, String(index));
        const at = safeText(entry.at, '');
        return (
          <tr key={id} data-testid={`row-audit-${id}`}>
            <th scope="row">
              {at ? (
                <time dateTime={at}>{formatDateTime(at)}</time>
              ) : (
                'Not recorded'
              )}
            </th>
            <td className="audit-what">
              {auditSentence(entry)}
              <details>
                <summary>
                  Details
                  <span className="usa-sr-only"> of entry {id}</span>
                </summary>
                <Facts
                  facts={[
                    ...auditFacts(entry),
                    {label: 'Entry number', value: id},
                    {label: 'Entry code', value: safeText(entry.action)},
                    {
                      label: 'Entry fingerprint',
                      value: (
                        <span className="mono">
                          {safeText(entry.entryHash)}
                        </span>
                      ),
                    },
                  ]}
                />
              </details>
            </td>
            <td>{auditActor(entry.actor)}</td>
          </tr>
        );
      })}
    </ListTable>
  );
}
