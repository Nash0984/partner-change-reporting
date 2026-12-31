import {useEffect, useMemo, useState} from 'react';
import {
  api,
  type ApiError,
  type PolicyRulePackage,
  type PolicyRuleSource,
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
import {RuleFiguresForm, RuleReading} from '../components/RuleFiguresForm';
import {nextDraft, parseDefinition, type Definition} from '../ruleDefinition';
import {useRemote} from '../useRemote';

function statusBadgeClass(status: string): string {
  if (status === 'published' || status === 'verified')
    return tagClass('active');
  if (status === 'approved') return tagClass('approved');
  if (status === 'withdrawn' || status === 'rejected')
    return tagClass('returned');
  return tagClass('pending');
}

export function TaxRulesPage() {
  const listRemote = useRemote(signal => api.policyRulePackages(signal), []);
  const packages = useMemo(
    () => listRemote.data?.packages ?? [],
    [listRemote.data?.packages],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PolicyRulePackage | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Create draft form
  const [newDefJson, setNewDefJson] = useState('');
  // The published package being copied into a new draft
  const [copyOf, setCopyOf] = useState<string | null>(null);
  // The form holds changes that are not saved. Reloading would drop them.
  const [unsaved, setUnsaved] = useState(false);
  // Source attachment form
  const [sourceUrl, setSourceUrl] = useState('');
  const [issuer, setIssuer] = useState('');
  const [title, setTitle] = useState('');
  const [citation, setCitation] = useState('');
  const [exactExcerpt, setExactExcerpt] = useState('');
  const [sourceEffectiveFrom, setSourceEffectiveFrom] = useState('');
  const [sourceEffectiveTo, setSourceEffectiveTo] = useState('');
  // Source review reason keyed by source id
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>(
    {},
  );
  // Withdraw dialog state
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');

  async function loadDetail(id: string) {
    setDetailLoading(true);
    try {
      const res = await api.policyRulePackage(id);
      setDetail(res.package);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not load rule package details.',
      );
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    if (!selectedId && packages.length > 0) {
      setSelectedId(packages[0].id);
    }
  }, [packages, selectedId]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId]);

  async function refreshAll(nextId?: string) {
    listRemote.reload();
    const target = nextId ?? selectedId;
    if (target) await loadDetail(target);
  }

  async function handleCreateDraft(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(newDefJson) as Record<string, unknown>;
    } catch {
      setError('Rule package definition must be valid JSON.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.createPolicyRulePackage(parsed);
      setNewDefJson('');
      setSelectedId(res.package.id);
      setDetail(res.package);
      setMessage(
        `Draft ${res.package.id} (${res.package.packageKey}@${res.package.version}) created.`,
      );
      listRemote.reload();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not create draft rule package.',
      );
    } finally {
      setBusy(false);
    }
  }

  /** Saves the form. Returns what the server refused. */
  async function saveFigures(
    definition: Definition,
    draftId?: string,
  ): Promise<string[]> {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const res = draftId
        ? await api.updatePolicyRulePackage(draftId, definition)
        : await api.createPolicyRulePackage(definition);
      setCopyOf(null);
      setSelectedId(res.package.id);
      setDetail(res.package);
      setMessage(
        `Draft ${res.package.id} saved. Re-run Z3 boundary proofs before approval.`,
      );
      listRemote.reload();
      return [];
    } catch (err) {
      const {details, message} = err as ApiError;
      return details?.length ? details : [message];
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSource(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api.addPolicyRuleSource(detail.id, {
        sourceUrl: sourceUrl.trim(),
        issuer: issuer.trim(),
        title: title.trim(),
        citation: citation.trim(),
        exactExcerpt,
        effectiveFrom: sourceEffectiveFrom.trim() || null,
        effectiveTo: sourceEffectiveTo.trim() || null,
      });
      setSourceUrl('');
      setIssuer('');
      setTitle('');
      setCitation('');
      setExactExcerpt('');
      setSourceEffectiveFrom('');
      setSourceEffectiveTo('');
      setMessage(
        'Primary authority source attached and marked pending review.',
      );
      await refreshAll(detail.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach source.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReviewSource(
    source: PolicyRuleSource,
    status: 'verified' | 'rejected',
  ) {
    if (!detail) return;
    const reason = (reviewReasons[source.id] || '').trim();
    if (reason.length < 12) {
      setError(
        'Enter a verification or rejection reason of at least 12 characters.',
      );
      return;
    }
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api.reviewPolicyRuleSource(detail.id, source.id, {status, reason});
      setReviewReasons(old => ({...old, [source.id]: ''}));
      setMessage(`Source ${source.id} marked ${status}.`);
      await refreshAll(detail.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not record source review.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleLifecycle(action: 'validate' | 'approve' | 'publish') {
    if (!detail) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      if (action === 'validate') {
        const res = await api.validatePolicyRulePackage(detail.id);
        setMessage(
          res.validation.allPassed
            ? `All Z3 boundary proofs passed (${res.validation.results?.length ?? 0} examples).`
            : 'One or more Z3 boundary examples failed. Review the validation table below.',
        );
      } else if (action === 'approve') {
        await api.approvePolicyRulePackage(detail.id);
        setMessage(`Package ${detail.id} approved and ready to publish.`);
      } else {
        await api.publishPolicyRulePackage(detail.id);
        setMessage(`Package ${detail.id} published for live Z3 decisions.`);
      }
      await refreshAll(detail.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Could not ${action} rule package.`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw() {
    if (!detail) return;
    if (withdrawReason.trim().length < 12) {
      setError('Provide a withdrawal reason of at least 12 characters.');
      return;
    }
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api.withdrawPolicyRulePackage(detail.id, withdrawReason.trim());
      setWithdrawOpen(false);
      setWithdrawReason('');
      setMessage(
        `Package ${detail.id} withdrawn. Affected live decisions now pause for manual review.`,
      );
      await refreshAll(detail.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not withdraw package.',
      );
      setWithdrawOpen(false);
    } finally {
      setBusy(false);
    }
  }

  const readable = detail ? parseDefinition(detail.definition) : null;
  const versionsOf = (packageKey: string) =>
    packages
      .filter(one => one.packageKey === packageKey)
      .map(one => one.version);

  return (
    <>
      <PageIntro
        eyebrow="Policy governance"
        title="Tax and benefit rule packages"
      >
        Author, source-verify, Z3-prove, approve, publish, and withdraw
        versioned policy packages. Automated decisions stay paused unless a
        verified, published package covers the program, jurisdiction, and
        effective date.
      </PageIntro>

      <Notice tone="warning" testId="notice-paused-default">
        Unverified rule packages are paused by default. Draft, rejected,
        outdated, or withdrawn packages cannot affect live tax calculations or
        eligibility determinations.
      </Notice>

      {message && (
        <Notice tone="success" testId="status-rule-success">
          {message}
        </Notice>
      )}
      {error && (
        <Notice tone="error" testId="status-rule-error">
          {error}
        </Notice>
      )}

      <div className="split" style={{marginTop: 18}}>
        <Panel
          title="Rule packages"
          subtitle="Select a package to inspect sources, Z3 proofs, and lifecycle controls."
          action={
            <button
              type="button"
              className="usa-button usa-button--outline"
              onClick={listRemote.reload}
              data-testid="button-refresh-rules"
            >
              Refresh
            </button>
          }
        >
          {listRemote.loading ? (
            <Loading label="Loading rule packages" />
          ) : listRemote.error ? (
            <ErrorState message={listRemote.error} retry={listRemote.reload} />
          ) : packages.length === 0 ? (
            <Empty title="No rule packages yet">
              Create a draft package below, attach verified primary authority
              sources, and run Z3 boundary proofs before approving.
            </Empty>
          ) : (
            <div className="list-cards" data-testid="list-rule-packages">
              {packages.map(pkg => (
                <article
                  key={pkg.id}
                  className="report-card"
                  style={
                    selectedId === pkg.id
                      ? {borderColor: 'var(--teal)', background: '#f2f8f5'}
                      : undefined
                  }
                  data-testid={`card-rule-${pkg.id}`}
                >
                  <div className="report-top">
                    <div>
                      <h3>
                        {pkg.packageKey}{' '}
                        <span className="mono">@{pkg.version}</span>
                      </h3>
                      <div className="report-meta">
                        <span>{pkg.id}</span>
                        <span>{pkg.family}</span>
                        <span>{pkg.programCode}</span>
                        <span>{pkg.jurisdictionCode}</span>
                        <span>
                          Effective {pkg.effectiveFrom}
                          {pkg.effectiveTo
                            ? ` to ${pkg.effectiveTo}`
                            : ' onward'}
                        </span>
                      </div>
                    </div>
                    <span className={statusBadgeClass(pkg.status)}>
                      {pkg.status}
                    </span>
                  </div>
                  <div className="decision-actions">
                    <button
                      type="button"
                      className={
                        selectedId === pkg.id
                          ? 'button compact'
                          : 'button secondary compact'
                      }
                      onClick={() => setSelectedId(pkg.id)}
                      data-testid={`button-select-rule-${pkg.id}`}
                    >
                      {selectedId === pkg.id ? 'Viewing' : 'Inspect'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          title="Package detail"
          subtitle="Sources, Z3 validation proofs, and publication controls."
          testId="panel-rule-detail"
        >
          {detailLoading ? (
            <Loading label="Loading package detail" />
          ) : !detail ? (
            <Empty title="Select a rule package">
              Choose a package from the list or create a new draft below.
            </Empty>
          ) : (
            <div className="stack">
              <div className="report-top">
                <div>
                  <h3>
                    {detail.packageKey}{' '}
                    <span className="mono">@{detail.version}</span>
                  </h3>
                  <div className="report-meta">
                    <span>ID: {detail.id}</span>
                    <span>Family: {detail.family}</span>
                    <span>Program: {detail.programCode}</span>
                    <span>Jurisdiction: {detail.jurisdictionCode}</span>
                    <span>Precedence: {detail.precedence}</span>
                  </div>
                  <p className="text-base-dark font-sans-3xs mono">
                    Digest: {detail.contentDigest}
                  </p>
                </div>
                <span
                  className={statusBadgeClass(detail.status)}
                  data-testid="badge-selected-status"
                >
                  {detail.status}
                </span>
              </div>

              {unsaved && (
                <Notice tone="warning">Save your changes first.</Notice>
              )}
              <div className="decision-actions">
                {detail.status === 'draft' && (
                  <>
                    <button
                      type="button"
                      className="usa-button usa-button--outline"
                      disabled={busy || unsaved}
                      onClick={() => void handleLifecycle('validate')}
                      data-testid="button-validate-rule"
                    >
                      Run Z3 boundary proofs
                    </button>
                    <button
                      type="button"
                      className="usa-button"
                      disabled={busy || unsaved}
                      onClick={() => void handleLifecycle('approve')}
                      data-testid="button-approve-rule"
                    >
                      Approve package
                    </button>
                  </>
                )}
                {detail.status === 'approved' && (
                  <button
                    type="button"
                    className="usa-button"
                    disabled={busy || unsaved}
                    onClick={() => void handleLifecycle('publish')}
                    data-testid="button-publish-rule"
                  >
                    Publish package
                  </button>
                )}
                {detail.status === 'published' && !withdrawOpen && (
                  <button
                    type="button"
                    className="usa-button usa-button--secondary"
                    disabled={busy || unsaved}
                    onClick={() => setWithdrawOpen(true)}
                    data-testid="button-withdraw-rule"
                  >
                    Withdraw package
                  </button>
                )}
              </div>

              {withdrawOpen && detail.status === 'published' && (
                <div
                  className="callout stack"
                  data-testid="panel-withdraw-confirm"
                >
                  <strong>
                    Withdraw {detail.packageKey}@{detail.version}?
                  </strong>
                  <p>
                    Withdrawing this package immediately pauses live Z3
                    determinations under it until another verified package is
                    published.
                  </p>
                  <Field label="Withdrawal reason (12+ characters)">
                    <input
                      value={withdrawReason}
                      onChange={e => setWithdrawReason(e.target.value)}
                      maxLength={1000}
                      autoFocus
                      data-testid="input-withdraw-reason"
                    />
                  </Field>
                  <div className="decision-actions">
                    <button
                      type="button"
                      className="usa-button usa-button--outline"
                      disabled={busy}
                      onClick={() => {
                        setWithdrawOpen(false);
                        setWithdrawReason('');
                      }}
                      data-testid="button-cancel-withdraw"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="usa-button usa-button--secondary"
                      disabled={busy || unsaved}
                      onClick={() => void handleWithdraw()}
                      data-testid="button-confirm-withdraw"
                    >
                      Confirm withdrawal
                    </button>
                  </div>
                </div>
              )}

              {detail.withdrawalReason && (
                <Notice tone="warning">
                  Withdrawn by {detail.withdrawnBy} on{' '}
                  <DateText value={detail.withdrawnAt} />:{' '}
                  {detail.withdrawalReason}
                </Notice>
              )}

              <div>
                <h3>Primary authority sources ({detail.sources.length})</h3>
                {detail.sources.length === 0 ? (
                  <p className="text-base-dark font-sans-3xs">
                    No sources attached yet. Attach and verify at least one
                    official primary source before approval.
                  </p>
                ) : (
                  <div className="list-cards">
                    {detail.sources.map(src => (
                      <div
                        key={src.id}
                        className="report-card"
                        data-testid={`card-source-${src.id}`}
                      >
                        <div className="report-top">
                          <div>
                            <strong>{src.title}</strong> ({src.issuer})
                            <div className="report-meta">
                              <span>{src.id}</span>
                              <span>{src.citation}</span>
                              {src.effectiveFrom && (
                                <span>From {src.effectiveFrom}</span>
                              )}
                              {src.effectiveTo && (
                                <span>To {src.effectiveTo}</span>
                              )}
                            </div>
                            <p className="text-base-dark font-sans-3xs mono">
                              {src.sourceUrl}
                            </p>
                          </div>
                          <span className={statusBadgeClass(src.status)}>
                            {src.status}
                          </span>
                        </div>
                        {src.exactExcerpt && <pre>{src.exactExcerpt}</pre>}
                        {src.verificationReason && (
                          <p className="text-base-dark font-sans-3xs">
                            Review note: {src.verificationReason}
                          </p>
                        )}
                        {detail.status === 'draft' &&
                          src.status === 'pending' && (
                            <div className="stack" style={{marginTop: 10}}>
                              <Field label="Verification or rejection reason (12+ characters)">
                                <input
                                  value={reviewReasons[src.id] || ''}
                                  onChange={e =>
                                    setReviewReasons(old => ({
                                      ...old,
                                      [src.id]: e.target.value,
                                    }))
                                  }
                                  maxLength={1000}
                                  data-testid={`input-source-reason-${src.id}`}
                                />
                              </Field>
                              <div className="decision-actions">
                                <button
                                  type="button"
                                  className="usa-button"
                                  disabled={busy || unsaved}
                                  onClick={() =>
                                    void handleReviewSource(src, 'verified')
                                  }
                                  data-testid={`button-verify-source-${src.id}`}
                                >
                                  Mark verified
                                </button>
                                <button
                                  type="button"
                                  className="usa-button usa-button--secondary"
                                  disabled={busy || unsaved}
                                  onClick={() =>
                                    void handleReviewSource(src, 'rejected')
                                  }
                                  data-testid={`button-reject-source-${src.id}`}
                                >
                                  Mark rejected
                                </button>
                              </div>
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                )}

                {detail.status === 'draft' && (
                  <details className="report-detail">
                    <summary>Attach primary authority source</summary>
                    <form
                      onSubmit={handleAddSource}
                      className="form-grid"
                      style={{marginTop: 12}}
                    >
                      <Field label="Official HTTPS URL" wide>
                        <input
                          type="url"
                          value={sourceUrl}
                          onChange={e => setSourceUrl(e.target.value)}
                          required
                          data-testid="input-source-url"
                        />
                      </Field>
                      <Field label="Issuer">
                        <input
                          value={issuer}
                          onChange={e => setIssuer(e.target.value)}
                          maxLength={160}
                          required
                          data-testid="input-source-issuer"
                        />
                      </Field>
                      <Field label="Document title">
                        <input
                          value={title}
                          onChange={e => setTitle(e.target.value)}
                          maxLength={240}
                          required
                          data-testid="input-source-title"
                        />
                      </Field>
                      <Field label="Exact citation" wide>
                        <input
                          value={citation}
                          onChange={e => setCitation(e.target.value)}
                          maxLength={500}
                          required
                          data-testid="input-source-citation"
                        />
                      </Field>
                      <Field label="Source effective from (YYYY-MM-DD)">
                        <input
                          value={sourceEffectiveFrom}
                          onChange={e => setSourceEffectiveFrom(e.target.value)}
                          placeholder="2026-01-01"
                        />
                      </Field>
                      <Field label="Source effective to (YYYY-MM-DD)">
                        <input
                          value={sourceEffectiveTo}
                          onChange={e => setSourceEffectiveTo(e.target.value)}
                          placeholder="2026-12-31"
                        />
                      </Field>
                      <Field
                        label="Exact quoted passage (no taxpayer data)"
                        wide
                      >
                        <textarea
                          value={exactExcerpt}
                          onChange={e => setExactExcerpt(e.target.value)}
                          maxLength={10000}
                          required
                          data-testid="input-source-excerpt"
                        />
                      </Field>
                      <div className="wide">
                        <button
                          type="submit"
                          className="usa-button usa-button--outline"
                          disabled={busy || unsaved}
                          data-testid="button-add-source"
                        >
                          Attach source
                        </button>
                      </div>
                    </form>
                  </details>
                )}
              </div>

              <div>
                <h3>Latest Z3 boundary validation</h3>
                {!detail.latestValidation ? (
                  <p className="text-base-dark font-sans-3xs">
                    No Z3 validation run recorded yet.
                  </p>
                ) : (
                  <div className="stack">
                    <Notice
                      tone={
                        detail.latestValidation.allPassed ? 'success' : 'error'
                      }
                    >
                      {detail.latestValidation.allPassed
                        ? 'All boundary examples proved unique by Z3.'
                        : 'Validation failed for one or more examples.'}{' '}
                      Solver:{' '}
                      {detail.latestValidation.solverVersion || 'unknown'} · Ran
                      by {detail.latestValidation.validatedBy} on{' '}
                      <DateText value={detail.latestValidation.validatedAt} />
                      {detail.latestValidation.contentDigest !==
                      detail.contentDigest
                        ? ' (Outdated — draft changed since validation.)'
                        : ''}
                    </Notice>
                    {Array.isArray(detail.latestValidation.results) &&
                      detail.latestValidation.results.length > 0 && (
                        <div
                          className="usa-table-container--scrollable"
                          tabIndex={0}
                        >
                          <table className="usa-table usa-table--borderless">
                            <thead>
                              <tr>
                                <th>Example</th>
                                <th>Solver</th>
                                <th>Unique proof</th>
                                <th>Expected match</th>
                                <th>Result</th>
                              </tr>
                            </thead>
                            <tbody>
                              {detail.latestValidation.results.map(ex => (
                                <tr key={ex.name}>
                                  <td>{ex.name}</td>
                                  <td className="mono">{ex.status}</td>
                                  <td>{ex.proofVerified ? 'Yes' : 'No'}</td>
                                  <td>{ex.expectedMatches ? 'Yes' : 'No'}</td>
                                  <td>
                                    <span
                                      className={statusBadgeClass(
                                        ex.passed ? 'verified' : 'rejected',
                                      )}
                                    >
                                      {ex.passed ? 'passed' : 'failed'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                  </div>
                )}
              </div>

              {detail.status !== 'draft' && readable && (
                <RuleReading definition={readable} />
              )}
              {!readable ? (
                <Notice tone="warning" silent>
                  This rule cannot be edited here yet.
                </Notice>
              ) : detail.status === 'draft' ? (
                <RuleFiguresForm
                  key={`${detail.id}-${detail.contentDigest}`}
                  initial={readable}
                  takenVersions={versionsOf(readable.packageKey).filter(
                    version => version !== detail.version,
                  )}
                  busy={busy}
                  submitLabel="Save draft changes"
                  onDirty={setUnsaved}
                  onSave={next => saveFigures(next, detail.id)}
                />
              ) : copyOf === detail.id ? (
                <RuleFiguresForm
                  key={`copy-${detail.id}`}
                  initial={nextDraft(readable)}
                  takenVersions={versionsOf(readable.packageKey)}
                  busy={busy}
                  submitLabel="Create draft copy"
                  onDirty={setUnsaved}
                  precedenceNote={
                    readable.effectiveTo === null
                      ? `Raised from ${readable.precedence} to ${readable.precedence + 1} so this copy takes over from the rule it came from, which has no end date.`
                      : undefined
                  }
                  onSave={next => saveFigures(next)}
                />
              ) : detail.status === 'published' ? (
                <div>
                  <button
                    type="button"
                    className="usa-button usa-button--outline"
                    onClick={() => setCopyOf(detail.id)}
                    data-testid="button-copy-rule"
                  >
                    Copy to new draft
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </Panel>
      </div>

      <details className="report-detail">
        <summary>For developers: new rule package (JSON)</summary>
        <Panel
          title="Create a new draft rule package"
          subtitle="Provide a typed package definition with facts, outputs, Z3 expressions, and boundary examples. Drafts never affect live decisions until verified, approved, and published."
        >
          <form onSubmit={handleCreateDraft} className="stack">
            <Field
              label="Rule package definition (JSON)"
              hint="Required top-level keys: name, packageKey, family, programCode, jurisdictionCode, version, effectiveFrom, effectiveTo, precedence, facts, outputs, expressions, examples."
              wide
            >
              <textarea
                value={newDefJson}
                onChange={e => setNewDefJson(e.target.value)}
                style={{minHeight: 200}}
                required
                data-testid="textarea-new-definition"
              />
            </Field>
            <div>
              <button
                type="submit"
                className="usa-button"
                disabled={busy}
                data-testid="button-create-draft"
              >
                {busy ? 'Saving…' : 'Create draft package'}
              </button>
            </div>
          </form>
        </Panel>
      </details>
    </>
  );
}
