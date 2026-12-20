// A set of backup codes with the two ways to keep them: a text file and the clipboard.
import {useState} from 'react';
import {backupCodesText} from '../secondFactor';

const BACKUP_CODE_COLUMNS = 2;

export function BackupCodesList({
  codes,
  account,
}: {
  codes: string[];
  account: string;
}) {
  const [copied, setCopied] = useState(false);

  function download() {
    const text = backupCodesText(codes, account);
    const url = URL.createObjectURL(new Blob([text], {type: 'text/plain'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'backup-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <ul
        className="mono"
        style={{
          columns: BACKUP_CODE_COLUMNS,
          listStyle: 'none',
          padding: 0,
        }}
        data-testid="list-backup-codes"
      >
        {codes.map(backupCode => (
          <li key={backupCode}>{backupCode}</li>
        ))}
      </ul>
      <div className="button-row">
        <button
          type="button"
          className="usa-button usa-button--outline"
          onClick={download}
        >
          Download as a text file
        </button>
        <button
          type="button"
          className="usa-button usa-button--outline"
          onClick={() => void copy()}
        >
          {copied ? 'Copied' : 'Copy codes'}
        </button>
      </div>
    </>
  );
}
