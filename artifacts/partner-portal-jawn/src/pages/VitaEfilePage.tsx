import {useEffect, useMemo, useState} from 'react';
import {
  api,
  staffHasProgramAccess,
  type StaffUser,
  type VitaAckStatus,
  type VitaEfileAuthority,
  type VitaMefPayload,
  type VitaTaxReturn,
} from '../api';
import {
  DateText,
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  PageIntro,
  Panel,
  tagClass,
} from '../components';
import {responseError, useRemote} from '../useRemote';

const VITA_ROLES = new Set([
  'vita_preparer',
  'vita_quality_reviewer',
  'vita_site_coordinator',
]);

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  calculated: 'Calculated',
  quality_reviewed: 'Quality reviewed',
  queued_efile: 'Queued for e-file',
  transmitted: 'Transmitted',
  accepted: 'Accepted',
  rejected: 'Rejected',
};

const FORM_LABELS: Record<string, string> = {
  federal_1040: 'Federal Form 1040 (preview)',
  state_md_502: 'Maryland Form 502 (preview)',
};

const AUTHORITY_LABELS: Record<VitaEfileAuthority, string> = {
  irs: 'IRS (Federal Form 1040)',
  state_md: 'Maryland Comptroller (Form 502)',
};

function hasVitaAccess(user: StaffUser): boolean {
  return (
    user.role === 'admin' ||
    VITA_ROLES.has(user.role) ||
    staffHasProgramAccess(user, 'vita')
  );
}

function downloadXml(payload: VitaMefPayload) {
  const blob = new Blob([payload.xmlPayload], {
    type: 'application/xml;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    payload.validationStatus === 'filing_ready'
      ? `${payload.returnId}-${payload.formType}-${payload.submissionId}.xml`
      : `${payload.returnId}-${payload.formType}-${payload.submissionId}-preview.xml`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function VitaEfilePage({user}: {user: StaffUser}) {
  const allowed = hasVitaAccess(user);
  const returnsRemote = useRemote(
    signal => (allowed ? api.vitaReturns(signal) : Promise.resolve(null)),
    [allowed],
  );
  const [selectedId, setSelectedId] = useState('');
  const [efin, setEfin] = useState('');
  const [softwareId, setSoftwareId] = useState('');
  const [filerName, setFilerName] = useState('');
  const [batchAuthority, setBatchAuthority] =
    useState<VitaEfileAuthority>('irs');
  const [batchId, setBatchId] = useState('');
  const [ackTransmissionId, setAckTransmissionId] = useState('');
  const [ackStatus, setAckStatus] = useState<VitaAckStatus>('accepted');
  const [ackCode, setAckCode] = useState('');
  const [ackMessage, setAckMessage] = useState('');
  const [expandedPayloadId, setExpandedPayloadId] = useState<string | null>(
    null,
  );
  const [busyAction, setBusyAction] = useState<'' | 'mef' | 'tx' | 'ack'>('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const returns = useMemo(
    () => returnsRemote.data?.returns ?? [],
    [returnsRemote.data?.returns],
  );
  const selectedReturn: VitaTaxReturn | null =
    returns.find(r => r.id === selectedId) || returns[0] || null;

  useEffect(() => {
    if (!selectedId && returns.length > 0) {
      setSelectedId(returns[0].id);
    }
  }, [returns, selectedId]);

  const payloadsRemote = useRemote(
    signal =>
      allowed && selectedReturn
        ? api.vitaMefPayloads(selectedReturn.id, signal)
        : Promise.resolve(null),
    [allowed, selectedReturn?.id],
  );
  const txRemote = useRemote(
    signal =>
      allowed && selectedReturn
        ? api.vitaTransmissions(selectedReturn.id, signal)
        : Promise.resolve(null),
    [allowed, selectedReturn?.id],
  );

  const payloads = payloadsRemote.data?.payloads || [];
  const transmissions = useMemo(
    () => txRemote.data?.transmissions ?? [],
    [txRemote.data?.transmissions],
  );
  const expectedFormType =
    batchAuthority === 'irs' ? 'federal_1040' : 'state_md_502';
  const todayIso = new Date().toISOString().slice(0, 10);
  const hasFilingReadyPayload = payloads.some(
    payload =>
      payload.formType === expectedFormType &&
      payload.validationStatus === 'filing_ready' &&
      payload.validationReleaseStatus === 'production' &&
      Boolean(payload.productionEffectiveFrom) &&
      String(payload.productionEffectiveFrom).slice(0, 10) <= todayIso &&
      payload.validationSummary.productionEligible &&
      payload.validationSummary.schemaValidation === 'passed' &&
      payload.validationSummary.businessRulesValidation === 'passed',
  );

  useEffect(() => {
    if (
      transmissions.length > 0 &&
      !transmissions.some(t => t.id === ackTransmissionId)
    ) {
      setAckTransmissionId(transmissions[0].id);
    }
  }, [transmissions, ackTransmissionId]);

  if (!allowed) {
    return (
      <>
        <PageIntro eyebrow="VITA e-file" title="VITA access required">
          This workspace is limited to administrators and staff assigned to VITA
          tax preparation or review.
        </PageIntro>
        <Panel title="Access notice">
          <p>
            Ask an administrator to assign your account a VITA role or VITA
            program access.
          </p>
        </Panel>
      </>
    );
  }

  async function handleGenerateMef(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedReturn) return;
    setError('');
    setMessage('');
    setBusyAction('mef');
    try {
      const res = await api.generateVitaMefXml(selectedReturn.id, {
        ...(efin.trim() ? {efin: efin.trim()} : {}),
        ...(softwareId.trim() ? {softwareId: softwareId.trim()} : {}),
        ...(filerName.trim() ? {filerName: filerName.trim()} : {}),
      });
      setMessage(
        `Generated ${res.payloads.length} XML preview(s) for ${selectedReturn.id}. They are not filing-ready.`,
      );
      payloadsRemote.reload();
      returnsRemote.reload();
    } catch (err) {
      setError(responseError(err));
    } finally {
      setBusyAction('');
    }
  }

  async function handleRecordTransmission(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedReturn) return;
    setError('');
    setMessage('');
    setBusyAction('tx');
    try {
      const res = await api.recordVitaTransmission(selectedReturn.id, {
        authority: batchAuthority,
        batchId: batchId.trim(),
      });
      setBatchId('');
      setMessage(
        `Recorded ${AUTHORITY_LABELS[batchAuthority]} transmission ${res.transmission.id} (batch ${res.transmission.batchId}).`,
      );
      txRemote.reload();
      returnsRemote.reload();
    } catch (err) {
      setError(responseError(err));
    } finally {
      setBusyAction('');
    }
  }

  async function handleRecordAck(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedReturn) return;
    setError('');
    setMessage('');
    setBusyAction('ack');
    try {
      const res = await api.recordVitaAcknowledgement(selectedReturn.id, {
        ...(ackTransmissionId ? {transmissionId: ackTransmissionId} : {}),
        ackStatus,
        ...(ackCode.trim() ? {ackCode: ackCode.trim()} : {}),
        ...(ackMessage.trim() ? {ackMessage: ackMessage.trim()} : {}),
      });
      setAckCode('');
      setAckMessage('');
      setMessage(
        `Recorded ${res.transmission.ackStatus} acknowledgement for ${res.transmission.id}. Return status is now ${STATUS_LABELS[res.taxReturn.status] || res.taxReturn.status}.`,
      );
      txRemote.reload();
      returnsRemote.reload();
    } catch (err) {
      setError(responseError(err));
    } finally {
      setBusyAction('');
    }
  }

  return (
    <>
      <PageIntro
        eyebrow="VITA e-file"
        title="VITA XML previews and transmission tracking"
      >
        Generate Federal Form 1040 and Maryland Form 502 XML previews for queued
        VITA returns and track transmission acknowledgements. Preview output is
        not validated against authority schemas or business rules and is not
        filing-ready.
      </PageIntro>

      {error && (
        <Notice tone="error" testId="status-vita-error">
          {error}
        </Notice>
      )}
      {message && (
        <Notice tone="success" testId="status-vita-message">
          {message}
        </Notice>
      )}

      <Panel
        title="VITA tax returns"
        subtitle="Select a return to generate XML previews or review transmission and acknowledgement status."
        testId="panel-vita-returns"
      >
        {returnsRemote.loading ? (
          <Loading label="Loading VITA tax returns" />
        ) : returnsRemote.error ? (
          <ErrorState
            message={returnsRemote.error}
            retry={returnsRemote.reload}
          />
        ) : returns.length === 0 ? (
          <Empty title="No VITA tax returns yet">
            Create, calculate, quality-review, and queue a VITA return for
            e-file to generate MeF XML payloads here.
          </Empty>
        ) : (
          <div className="usa-table-container--scrollable" tabIndex={0}>
            <table
              className="usa-table usa-table--borderless"
              data-testid="table-vita-returns"
            >
              <thead>
                <tr>
                  <th>Return</th>
                  <th>Case</th>
                  <th>Tax year</th>
                  <th>Jurisdiction</th>
                  <th>Status</th>
                  <th>Prepared / Reviewed</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {returns.map(ret => {
                  const active = selectedReturn?.id === ret.id;
                  return (
                    <tr key={ret.id} aria-selected={active}>
                      <td>
                        <strong>{ret.id}</strong>
                      </td>
                      <td>{ret.caseId}</td>
                      <td>{ret.taxYear}</td>
                      <td>{ret.jurisdictionCode}</td>
                      <td>
                        <span
                          className={tagClass(
                            ret.status === 'accepted'
                              ? 'ok'
                              : ret.status === 'rejected'
                                ? 'bad'
                                : undefined,
                          )}
                        >
                          {STATUS_LABELS[ret.status] || ret.status}
                        </span>
                      </td>
                      <td>
                        {ret.preparedBy}
                        {ret.reviewedBy ? ` / ${ret.reviewedBy}` : ''}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={
                            active
                              ? 'usa-button'
                              : 'usa-button usa-button--outline'
                          }
                          onClick={() => setSelectedId(ret.id)}
                          data-testid={`button-select-return-${ret.id}`}
                        >
                          {active ? 'Selected' : 'Inspect'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {selectedReturn && (
        <>
          <Panel
            title={`Generate XML preview for ${selectedReturn.id}`}
            subtitle={`Status: ${STATUS_LABELS[selectedReturn.status] || selectedReturn.status} · Retention: ${selectedReturn.retentionTag}`}
            testId="panel-vita-mef-generate"
          >
            {selectedReturn.status !== 'queued_efile' ? (
              <Notice tone="info">
                MeF XML generation is enabled once a return is queued for e-file
                with independent quality review and taxpayer Form 8879
                e-signature.
              </Notice>
            ) : (
              <form
                onSubmit={handleGenerateMef}
                className="stack"
                data-testid="form-generate-mef"
              >
                <Notice tone="info">
                  No production-eligible IRS or Maryland validation packages are
                  configured. Generated files are previews only; the server will
                  not record them as filing-ready or allow a transmission batch.
                </Notice>
                <div className="form-grid">
                  <Field
                    label="IRS EFIN (6 digits)"
                    hint="Required unless configured on the server."
                  >
                    <input
                      value={efin}
                      onChange={e => setEfin(e.target.value)}
                      pattern="\d{6}"
                      maxLength={6}
                      placeholder="6-digit EFIN"
                      data-testid="input-mef-efin"
                    />
                  </Field>
                  <Field
                    label="IRS MeF Software ID (8 digits)"
                    hint="Required unless configured on the server."
                  >
                    <input
                      value={softwareId}
                      onChange={e => setSoftwareId(e.target.value)}
                      pattern="\d{8}"
                      maxLength={8}
                      placeholder="8-digit Software ID"
                      data-testid="input-mef-software-id"
                    />
                  </Field>
                  <Field
                    label="Filer name (optional)"
                    hint="Overrides default case reference on XML header."
                  >
                    <input
                      value={filerName}
                      onChange={e => setFilerName(e.target.value)}
                      maxLength={75}
                      data-testid="input-mef-filer-name"
                    />
                  </Field>
                </div>
                <div>
                  <button
                    type="submit"
                    className="usa-button"
                    disabled={busyAction !== ''}
                    data-testid="button-generate-mef"
                  >
                    {busyAction === 'mef'
                      ? 'Generating preview…'
                      : 'Generate XML preview'}
                  </button>
                </div>
              </form>
            )}

            <div className="stack" style={{marginTop: 18}}>
              <h3>Generated XML previews</h3>
              {payloadsRemote.loading ? (
                <Loading label="Loading MeF payloads" />
              ) : payloadsRemote.error ? (
                <ErrorState
                  message={payloadsRemote.error}
                  retry={payloadsRemote.reload}
                />
              ) : payloads.length === 0 ? (
                <Empty title="No XML previews generated yet">
                  Generate Federal Form 1040
                  {selectedReturn.jurisdictionCode === 'US-MD'
                    ? ' and Maryland Form 502'
                    : ''}{' '}
                  XML previews above.
                </Empty>
              ) : (
                payloads.map(p => (
                  <div
                    key={p.id}
                    className="callout stack"
                    data-testid={`card-mef-${p.formType}`}
                  >
                    <div className="app-panel__head">
                      <div>
                        <strong>{FORM_LABELS[p.formType] || p.formType}</strong>
                        <p>
                          Submission ID: <code>{p.submissionId}</code> · Status:{' '}
                          {p.validationStatus === 'filing_ready'
                            ? 'Filing-ready'
                            : p.validationStatus === 'invalid'
                              ? 'Invalid'
                              : 'Preview only'}{' '}
                          · Schema: {p.schemaVersion || 'No package version'} ·
                          XSD checks: {p.validationSummary.schemaValidation} ·
                          Business rules:{' '}
                          {p.validationSummary.businessRulesValidation} ·
                          SHA-256: <code>{p.xmlSha256.slice(0, 16)}…</code>
                        </p>
                      </div>
                      <div className="page-actions">
                        <button
                          type="button"
                          className="usa-button usa-button--outline"
                          onClick={() =>
                            setExpandedPayloadId(
                              expandedPayloadId === p.id ? null : p.id,
                            )
                          }
                          data-testid={`button-toggle-xml-${p.id}`}
                        >
                          {expandedPayloadId === p.id
                            ? 'Hide XML'
                            : 'View preview XML'}
                        </button>
                        <button
                          type="button"
                          className="usa-button usa-button--outline"
                          onClick={() => downloadXml(p)}
                          data-testid={`button-download-xml-${p.id}`}
                        >
                          Download preview XML
                        </button>
                      </div>
                    </div>
                    {expandedPayloadId === p.id && (
                      <pre
                        style={{
                          overflowX: 'auto',
                          padding: 12,
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                        data-testid={`pre-xml-${p.id}`}
                      >
                        {p.xmlPayload}
                      </pre>
                    )}
                  </div>
                ))
              )}
            </div>
          </Panel>

          <Panel
            title={`Transmission batches and acknowledgements for ${selectedReturn.id}`}
            subtitle="Record outbound IRS or Maryland batch IDs and log acceptance or rejection acknowledgements. Audit entries automatically redact Federal Tax Information."
            testId="panel-vita-transmissions"
          >
            {!hasFilingReadyPayload && (
              <Notice tone="info">
                Transmission recording is unavailable because no payload has
                passed a production-eligible authority schema and business-rule
                package. Preview XML cannot be recorded as filed.
              </Notice>
            )}
            <div className="form-grid">
              <form
                onSubmit={handleRecordTransmission}
                className="stack"
                data-testid="form-record-transmission"
              >
                <h3>1. Record transmission batch</h3>
                <Field label="Filing authority">
                  <select
                    value={batchAuthority}
                    onChange={e =>
                      setBatchAuthority(e.target.value as VitaEfileAuthority)
                    }
                    data-testid="select-tx-authority"
                  >
                    <option value="irs">IRS (Federal Form 1040)</option>
                    {selectedReturn.jurisdictionCode === 'US-MD' && (
                      <option value="state_md">
                        Maryland Comptroller (Form 502)
                      </option>
                    )}
                  </select>
                </Field>
                <Field
                  label="Transmission batch ID"
                  hint="Identifier assigned by your e-file transmitter."
                >
                  <input
                    value={batchId}
                    onChange={e => setBatchId(e.target.value)}
                    required
                    maxLength={80}
                    placeholder="BATCH-2026-0415-01"
                    data-testid="input-tx-batch-id"
                  />
                </Field>
                <div>
                  <button
                    type="submit"
                    className="usa-button"
                    disabled={
                      busyAction !== '' ||
                      !hasFilingReadyPayload ||
                      !['queued_efile', 'transmitted'].includes(
                        selectedReturn.status,
                      )
                    }
                    data-testid="button-record-tx"
                  >
                    {busyAction === 'tx'
                      ? 'Recording…'
                      : 'Record transmission batch'}
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleRecordAck}
                className="stack"
                data-testid="form-record-ack"
              >
                <h3>2. Record IRS / state acknowledgement</h3>
                <Field label="Transmission">
                  <select
                    value={ackTransmissionId}
                    onChange={e => setAckTransmissionId(e.target.value)}
                    disabled={transmissions.length === 0}
                    data-testid="select-ack-tx"
                  >
                    {transmissions.length === 0 ? (
                      <option value="">No transmissions recorded</option>
                    ) : (
                      transmissions.map(t => (
                        <option key={t.id} value={t.id}>
                          {t.id} · {t.authority.toUpperCase()} · {t.batchId}
                        </option>
                      ))
                    )}
                  </select>
                </Field>
                <Field label="Acknowledgement outcome">
                  <select
                    value={ackStatus}
                    onChange={e =>
                      setAckStatus(e.target.value as VitaAckStatus)
                    }
                    data-testid="select-ack-status"
                  >
                    <option value="accepted">Accepted</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </Field>
                <Field
                  label="IRS / state code"
                  hint="Required when rejected (for example, IND-031-04)."
                >
                  <input
                    value={ackCode}
                    onChange={e => setAckCode(e.target.value)}
                    required={ackStatus === 'rejected'}
                    maxLength={60}
                    data-testid="input-ack-code"
                  />
                </Field>
                <Field
                  label="Acknowledgement notes"
                  hint="Do not include taxpayer SSNs or raw tax amounts."
                >
                  <input
                    value={ackMessage}
                    onChange={e => setAckMessage(e.target.value)}
                    maxLength={500}
                    data-testid="input-ack-message"
                  />
                </Field>
                <div>
                  <button
                    type="submit"
                    className="usa-button"
                    disabled={busyAction !== '' || transmissions.length === 0}
                    data-testid="button-record-ack"
                  >
                    {busyAction === 'ack'
                      ? 'Recording…'
                      : 'Record acknowledgement'}
                  </button>
                </div>
              </form>
            </div>

            <div className="stack" style={{marginTop: 18}}>
              <h3>Transmission history</h3>
              {txRemote.loading ? (
                <Loading label="Loading transmissions" />
              ) : txRemote.error ? (
                <ErrorState message={txRemote.error} retry={txRemote.reload} />
              ) : transmissions.length === 0 ? (
                <Empty title="No transmissions recorded yet">
                  Record an IRS or Maryland transmission batch once MeF XML has
                  been generated.
                </Empty>
              ) : (
                <div className="usa-table-container--scrollable" tabIndex={0}>
                  <table
                    className="usa-table usa-table--borderless"
                    data-testid="table-vita-transmissions"
                  >
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Authority</th>
                        <th>Batch ID</th>
                        <th>Submission ID</th>
                        <th>Status</th>
                        <th>Ack code / notes</th>
                        <th>Recorded</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transmissions.map(t => (
                        <tr key={t.id}>
                          <td>{t.id}</td>
                          <td>
                            {AUTHORITY_LABELS[t.authority] || t.authority}
                          </td>
                          <td>
                            <code>{t.batchId}</code>
                          </td>
                          <td>
                            <code>{t.submissionId}</code>
                          </td>
                          <td>
                            <span
                              className={tagClass(
                                t.transmissionStatus === 'accepted'
                                  ? 'ok'
                                  : t.transmissionStatus === 'rejected'
                                    ? 'bad'
                                    : undefined,
                              )}
                            >
                              {t.transmissionStatus}
                            </span>
                          </td>
                          <td>
                            {t.ackCode ? <code>{t.ackCode}</code> : '—'}
                            {t.ackMessage ? ` · ${t.ackMessage}` : ''}
                          </td>
                          <td>
                            <DateText
                              value={t.ackReceivedAt || t.transmittedAt}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Panel>
        </>
      )}
    </>
  );
}
