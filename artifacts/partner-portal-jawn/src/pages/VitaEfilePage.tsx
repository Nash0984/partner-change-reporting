// E-file, one return at a time: make the form files, record that they were sent, and record the answer.
import {useState, type FormEvent, type ReactNode} from 'react';
import {Link, useSearch} from 'wouter';
import {
  api,
  staffHasVitaAccess,
  type StaffUser,
  type VitaAckStatus,
  type VitaEfileAuthority,
  type VitaEfileTransmission,
  type VitaMefPayload,
  type VitaTaxReturn,
} from '../api';
import {
  DateText,
  ErrorState,
  Facts,
  Field,
  Loading,
  Notice,
  PageIntro,
  Panel,
  tagClass,
} from '../components';
import {BackTo, ListTable} from '../components/AdminParts';
import {AnswerField} from '../components/AnswerField';
import {TaxActionMessage} from '../components/TaxActionMessage';
import {returnStep} from '../components/taxHelpWords';
import {useRemote} from '../useRemote';

const EFILE = '/staff/vita-efile';
const FORMS: Record<VitaMefPayload['formType'], string> = {
  federal_1040: 'Federal Form 1040',
  state_md_502: 'Maryland Form 502',
};
const AUTHORITIES: Record<VitaEfileAuthority, string> = {
  irs: 'IRS, Form 1040',
  state_md: 'Maryland Comptroller, Form 502',
};
const ANSWERS: Record<
  VitaEfileTransmission['transmissionStatus'],
  {label: string; tone: string}
> = {
  transmitted: {label: 'Waiting for an answer', tone: 'pending'},
  accepted: {label: 'Accepted', tone: 'approved'},
  rejected: {label: 'Rejected', tone: 'returned'},
};
const FORM_FILES: Record<VitaMefPayload['validationStatus'], string> = {
  filing_ready: 'Ready to file',
  invalid: 'Has errors',
  preview: 'Preview, cannot be filed',
};
const CHECKS = {
  not_run: 'Not run',
  passed: 'Passed',
  failed: 'Failed',
} as const;

function download(file: VitaMefPayload) {
  const url = URL.createObjectURL(
    new Blob([file.xmlPayload], {type: 'application/xml;charset=utf-8'}),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${file.returnId}-${file.formType}-${file.submissionId}${
    file.validationStatus === 'filing_ready' ? '' : '-preview'
  }.xml`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** The server makes the same check before it records anything as sent. */
function canBeFiled(file: VitaMefPayload, authority: VitaEfileAuthority) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    file.formType === (authority === 'irs' ? 'federal_1040' : 'state_md_502') &&
    file.validationStatus === 'filing_ready' &&
    file.validationReleaseStatus === 'production' &&
    Boolean(file.productionEffectiveFrom) &&
    String(file.productionEffectiveFrom).slice(0, 10) <= today &&
    file.validationSummary.productionEligible &&
    file.validationSummary.schemaValidation === 'passed' &&
    file.validationSummary.businessRulesValidation === 'passed'
  );
}

export function VitaEfilePage({user}: {user: StaffUser}) {
  const allowed = staffHasVitaAccess(user);
  const remote = useRemote(
    signal => (allowed ? api.vitaReturns(signal) : Promise.resolve(null)),
    [allowed],
  );
  const asked = new URLSearchParams(useSearch()).get('return');
  const sendable = (remote.data?.returns ?? []).filter(({status}) =>
    ['queued_efile', 'transmitted', 'accepted', 'rejected'].includes(status),
  );
  const open = remote.data?.returns.find(({id}) => id === asked);

  if (!allowed)
    return (
      <PageIntro title="Your account does not cover free tax help">
        Ask an administrator to add it if your work needs this page.
      </PageIntro>
    );
  if (!remote.data)
    return (
      <>
        <PageIntro title="E-file" />
        {remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : (
          <Loading label="Loading tax returns" />
        )}
      </>
    );
  if (open)
    return <SendReturn key={open.id} item={open} onChanged={remote.reload} />;
  return (
    <>
      <PageIntro title="E-file">
        Returns that passed their quality review and were queued. Open one to
        make its form files and follow what happened.
      </PageIntro>
      {asked && (
        <Notice tone="warning" silent>
          We could not find return {asked}.
        </Notice>
      )}
      {sendable.length > 0 ? (
        <ListTable
          label="Returns to e-file"
          columns={['Return', 'Status', 'Prepared by', 'Reviewed by']}
          testId="table-vita-returns"
        >
          {sendable.map(item => {
            const step = returnStep(item.status);
            return (
              <tr key={item.id}>
                <th scope="row">
                  <Link
                    href={`${EFILE}?return=${encodeURIComponent(item.id)}`}
                    data-testid={`button-select-return-${item.id}`}
                  >
                    {item.taxYear} return, {item.id}
                  </Link>
                  <span className="staff-table__under">Case {item.caseId}</span>
                </th>
                <td>
                  <span className={tagClass(step.tone)}>{step.label}</span>
                </td>
                <td>{item.preparedBy}</td>
                <td>{item.reviewedBy ?? 'Not reviewed'}</td>
              </tr>
            );
          })}
        </ListTable>
      ) : (
        <p data-testid="text-none-to-efile">
          No return is queued. Queue one on the{' '}
          <Link href="/staff/vita/returns">Tax returns page</Link>.
        </p>
      )}
    </>
  );
}

function SendReturn({
  item,
  onChanged,
}: {
  item: VitaTaxReturn;
  onChanged: () => void;
}) {
  const files = useRemote(
    signal => api.vitaMefPayloads(item.id, signal),
    [item.id],
  );
  const sent = useRemote(
    signal => api.vitaTransmissions(item.id, signal),
    [item.id],
  );
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState<unknown>(null);
  const step = returnStep(item.status);

  const save: Save = async (work, text) => {
    setBusy(true);
    setDone('');
    setError(null);
    try {
      await work();
      setDone(text);
      files.reload();
      sent.reload();
      onChanged();
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const payloads = files.data?.payloads ?? [];
  const transmissions = sent.data?.transmissions ?? [];
  const maryland = item.jurisdictionCode === 'US-MD';
  const authorities = (
    maryland ? ['irs', 'state_md'] : ['irs']
  ) as VitaEfileAuthority[];
  const ready = authorities.filter(authority =>
    payloads.some(file => canBeFiled(file, authority)),
  );
  return (
    <>
      <BackTo href={EFILE}>All returns to e-file</BackTo>
      <PageIntro
        title={`E-file the ${item.taxYear} return for case ${item.caseId}`}
        actions={<span className={tagClass(step.tone)}>{step.label}</span>}
      />
      <div className="stack">
        <TaxActionMessage done={done} error={error} />
        <Panel title="1. Make the form files" testId="panel-vita-mef-generate">
          {files.error ? (
            <ErrorState message={files.error} retry={files.reload} />
          ) : !files.data ? (
            <Loading label="Loading form files" />
          ) : (
            payloads.map(file => <FormFile key={file.id} file={file} />)
          )}
          {item.status === 'queued_efile' ? (
            <MakeFiles item={item} busy={busy} onSave={save} />
          ) : (
            payloads.length === 0 && (
              <p>Form files can be made while a return is queued.</p>
            )
          )}
        </Panel>
        <Panel
          title="2. Record that it was sent"
          testId="panel-vita-transmissions"
        >
          {ready.length > 0 &&
          ['queued_efile', 'transmitted'].includes(item.status) ? (
            <RecordSending
              item={item}
              authorities={ready}
              busy={busy}
              onSave={save}
            />
          ) : (
            <p>
              Nothing can be recorded as sent until a form file passes the IRS
              or jurisdiction’s own checks. A preview never counts as filed.
            </p>
          )}
        </Panel>
        <Panel title="3. Record the answer">
          {sent.error ? (
            <ErrorState message={sent.error} retry={sent.reload} />
          ) : !sent.data ? (
            <Loading label="Loading what was sent" />
          ) : transmissions.length === 0 ? (
            <p>Nothing was sent yet.</p>
          ) : (
            <>
              <ListTable
                label="What was sent"
                columns={['Sent to', 'Answer', 'Date']}
                testId="table-vita-transmissions"
              >
                {transmissions.map(one => (
                  <tr key={one.id}>
                    <th scope="row">
                      {AUTHORITIES[one.authority]}
                      <span className="staff-table__under">
                        Batch {one.batchId}, submission {one.submissionId}
                      </span>
                    </th>
                    <td>
                      <span
                        className={tagClass(
                          ANSWERS[one.transmissionStatus].tone,
                        )}
                      >
                        {ANSWERS[one.transmissionStatus].label}
                      </span>
                      {(one.ackCode || one.ackMessage) && (
                        <span className="staff-table__under">
                          {[one.ackCode, one.ackMessage]
                            .filter(Boolean)
                            .join(': ')}
                        </span>
                      )}
                    </td>
                    <td>
                      <DateText
                        value={one.ackReceivedAt || one.transmittedAt}
                      />
                    </td>
                  </tr>
                ))}
              </ListTable>
              <RecordAnswer
                item={item}
                transmissions={transmissions}
                busy={busy}
                onSave={save}
              />
            </>
          )}
        </Panel>
      </div>
    </>
  );
}

type Save = (work: () => Promise<unknown>, done: string) => Promise<boolean>;
type StepProps = {item: VitaTaxReturn; busy: boolean; onSave: Save};

function FormFile({file}: {file: VitaMefPayload}) {
  const {validationSummary: checks} = file;
  return (
    <div data-testid={`card-mef-${file.formType}`}>
      <h3>{FORMS[file.formType] ?? file.formType}</h3>
      <Facts
        facts={[
          {label: 'Status', value: FORM_FILES[file.validationStatus]},
          {label: 'Submission number', value: file.submissionId},
          {label: 'Made', value: <DateText value={file.generatedAt} />},
          {label: 'Format check', value: CHECKS[checks.schemaValidation]},
          {
            label: 'Filing rules check',
            value: CHECKS[checks.businessRulesValidation],
          },
          ...(checks.errors.length > 0
            ? [{label: 'Errors', value: checks.errors.join(' ')}]
            : []),
        ]}
      />
      <button
        type="button"
        className="usa-button usa-button--outline"
        onClick={() => download(file)}
        data-testid={`button-download-xml-${file.id}`}
      >
        Download the file
        <span className="usa-sr-only"> for {FORMS[file.formType]}</span>
      </button>
      <details>
        <summary>For your e-file software support</summary>
        <Facts
          facts={[
            {label: 'Schema version', value: file.schemaVersion ?? 'None set'},
            {
              label: 'File fingerprint',
              value: <span className="mono">{file.xmlSha256}</span>,
            },
          ]}
        />
        <pre tabIndex={0} data-testid={`pre-xml-${file.id}`}>
          {file.xmlPayload}
        </pre>
      </details>
    </div>
  );
}

function StepForm({
  testId,
  onSubmit,
  children,
}: {
  testId: string;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
      data-testid={testId}
    >
      {children}
    </form>
  );
}

function MakeFiles({item, busy, onSave}: StepProps) {
  const [efin, setEfin] = useState('');
  const [softwareId, setSoftwareId] = useState('');
  const [filerName, setFilerName] = useState('');
  return (
    <StepForm
      testId="form-generate-mef"
      onSubmit={() =>
        void onSave(
          () =>
            api.generateVitaMefXml(item.id, {
              ...(efin.trim() ? {efin: efin.trim()} : {}),
              ...(softwareId.trim() ? {softwareId: softwareId.trim()} : {}),
              ...(filerName.trim() ? {filerName: filerName.trim()} : {}),
            }),
          'The form files are made. Check each one’s status before you use it.',
        )
      }
    >
      <p>
        These files are previews for checking. Your site’s approved e-file
        software sends the return.
      </p>
      <div className="answer-grid">
        <AnswerField
          id="efile-efin"
          label="Site EFIN"
          optional
          hint="6 digits. Leave blank if your agency already set it."
        >
          <input
            value={efin}
            onChange={e => setEfin(e.target.value)}
            pattern="\d{6}"
            title="6 digits"
            maxLength={6}
            inputMode="numeric"
            data-testid="input-mef-efin"
          />
        </AnswerField>
        <AnswerField
          id="efile-software"
          label="IRS software ID"
          optional
          hint="8 digits. Leave blank if your agency already set it."
        >
          <input
            value={softwareId}
            onChange={e => setSoftwareId(e.target.value)}
            pattern="\d{8}"
            title="8 digits"
            maxLength={8}
            inputMode="numeric"
            data-testid="input-mef-software-id"
          />
        </AnswerField>
        <AnswerField
          id="efile-filer"
          label="Filer name"
          optional
          hint="The file shows the case number when this is blank."
        >
          <input
            value={filerName}
            onChange={e => setFilerName(e.target.value)}
            maxLength={75}
            autoComplete="off"
            data-testid="input-mef-filer-name"
          />
        </AnswerField>
      </div>
      <button
        type="submit"
        className="usa-button"
        disabled={busy}
        data-testid="button-generate-mef"
      >
        {busy ? 'Working…' : 'Make the form files'}
      </button>
    </StepForm>
  );
}

function RecordSending({
  item,
  authorities,
  busy,
  onSave,
}: StepProps & {authorities: VitaEfileAuthority[]}) {
  const [authority, setAuthority] = useState(authorities[0]);
  const [batchId, setBatchId] = useState('');
  return (
    <StepForm
      testId="form-record-transmission"
      onSubmit={() =>
        void onSave(
          () =>
            api.recordVitaTransmission(item.id, {
              authority,
              batchId: batchId.trim(),
            }),
          `Batch ${batchId.trim()} is recorded as sent.`,
        )
      }
    >
      <Field label="Sent to">
        <select
          value={authority}
          onChange={e => setAuthority(e.target.value as VitaEfileAuthority)}
          data-testid="select-tx-authority"
        >
          {authorities.map(one => (
            <option key={one} value={one}>
              {AUTHORITIES[one]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Batch number" hint="Your e-file software shows it.">
        <input
          value={batchId}
          onChange={e => setBatchId(e.target.value)}
          required
          maxLength={80}
          autoComplete="off"
          data-testid="input-tx-batch-id"
        />
      </Field>
      <button
        type="submit"
        className="usa-button margin-top-2"
        disabled={busy}
        data-testid="button-record-tx"
      >
        Record as sent
      </button>
    </StepForm>
  );
}

function RecordAnswer({
  item,
  transmissions,
  busy,
  onSave,
}: StepProps & {transmissions: VitaEfileTransmission[]}) {
  const [chosen, setChosen] = useState('');
  const [status, setStatus] = useState<VitaAckStatus>('accepted');
  const [code, setCode] = useState('');
  const [notes, setNotes] = useState('');
  const transmissionId = chosen || transmissions[0].id;
  return (
    <StepForm
      testId="form-record-ack"
      onSubmit={() =>
        void onSave(
          () =>
            api.recordVitaAcknowledgement(item.id, {
              transmissionId,
              ackStatus: status,
              ...(code.trim() ? {ackCode: code.trim()} : {}),
              ...(notes.trim() ? {ackMessage: notes.trim()} : {}),
            }),
          `The return is recorded as ${status}.`,
        ).then(saved => {
          if (!saved) return;
          setCode('');
          setNotes('');
        })
      }
    >
      <div className="answer-grid">
        {transmissions.length > 1 && (
          <Field label="Which batch is the answer for?">
            <select
              value={transmissionId}
              onChange={e => setChosen(e.target.value)}
              data-testid="select-ack-tx"
            >
              {transmissions.map(one => (
                <option key={one.id} value={one.id}>
                  {one.batchId}, {AUTHORITIES[one.authority]}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Answer">
          <select
            value={status}
            onChange={e => setStatus(e.target.value as VitaAckStatus)}
            data-testid="select-ack-status"
          >
            <option value="accepted">Accepted</option>
            <option value="rejected">Rejected</option>
          </select>
        </Field>
        <Field
          label={status === 'rejected' ? 'Rejection code' : 'Code (optional)'}
          hint="Such as IND-031-04."
        >
          <input
            value={code}
            onChange={e => setCode(e.target.value)}
            required={status === 'rejected'}
            maxLength={60}
            autoComplete="off"
            data-testid="input-ack-code"
          />
        </Field>
        <Field
          label="Notes (optional)"
          hint="No Social Security numbers or tax amounts."
        >
          <input
            value={notes}
            onChange={e => setNotes(e.target.value)}
            maxLength={500}
            data-testid="input-ack-message"
          />
        </Field>
      </div>
      <button
        type="submit"
        className="usa-button"
        disabled={busy}
        data-testid="button-record-ack"
      >
        Record this answer
      </button>
    </StepForm>
  );
}
