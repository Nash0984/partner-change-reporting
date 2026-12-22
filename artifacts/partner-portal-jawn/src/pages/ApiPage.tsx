import {useRemote} from '../useRemote';
import {api} from '../api';
import {parseApiSpecification} from '../api-directory';
import {Empty, ErrorState, Loading, PageIntro, Panel} from '../components';

function operationDetails(operation: Record<string, unknown>) {
  try {
    return (
      JSON.stringify(operation, null, 2) ?? 'Operation details unavailable.'
    );
  } catch {
    return 'Operation details unavailable.';
  }
}

export function ApiSpecificationPanel({
  data,
  loading = false,
  error = '',
  reload,
}: {
  data: unknown;
  loading?: boolean;
  error?: string;
  reload: () => void;
}) {
  const parsed = !loading && !error ? parseApiSpecification(data) : null;
  const specError = error || (parsed && !parsed.ok ? parsed.error : '');
  const rows = parsed && parsed.ok ? parsed.operations : [];

  return (
    <Panel
      title={parsed && parsed.ok ? parsed.title : 'Live API specification'}
      subtitle={
        parsed && parsed.ok
          ? `OpenAPI ${parsed.openapi} · version ${parsed.version}`
          : 'Loaded directly from the service.'
      }
      action={
        <a
          className="usa-button usa-button--outline"
          href="/openapi.json"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="link-open-openapi"
        >
          Open raw specification
        </a>
      }
    >
      {loading ? (
        <Loading />
      ) : specError ? (
        <ErrorState message={specError} retry={reload} />
      ) : rows.length === 0 ? (
        <Empty title="No API operations returned">
          The live specification did not include any paths.
        </Empty>
      ) : (
        <div data-testid="list-api-operations">
          {rows.map((op, index) => (
            <article
              className="api-path"
              key={`${op.method}-${op.path}-${index}`}
              data-testid={`api-operation-${index}`}
            >
              <span className="api-method">{op.method}</span>
              <div>
                <div className="api-route">{op.path}</div>
                <p className="text-base-dark font-sans-3xs">{op.summary}</p>
                <div className="font-sans-3xs text-base-dark margin-bottom-1">
                  <strong>Auth:</strong>{' '}
                  {op.securitySchemes.length > 0
                    ? op.securitySchemes.join(', ')
                    : 'Public / no signature required'}
                  {op.parameters.length > 0 && (
                    <>
                      {' · '}
                      <strong>Parameters:</strong>{' '}
                      {op.parameters
                        .map(
                          p =>
                            `${p.name} (${p.location}${p.required ? ', required' : ''})`,
                        )
                        .join(', ')}
                    </>
                  )}
                  {op.requestBody && (
                    <>
                      <br />
                      <strong>Request body:</strong>{' '}
                      {op.requestBody.contentTypes.join(', ') || 'JSON'}
                      {op.requestBody.required ? ' (required)' : ' (optional)'}
                      {op.requestBody.fields.length > 0 && (
                        <>
                          {' — '}
                          {op.requestBody.fields
                            .map(
                              f =>
                                `${f.name}${f.required ? '*' : ''} (${f.type})`,
                            )
                            .join(', ')}
                        </>
                      )}
                    </>
                  )}
                  {op.responses.length > 0 && (
                    <>
                      <br />
                      <strong>Responses:</strong>{' '}
                      {op.responses
                        .map(
                          r =>
                            `${r.status} (${r.description}${r.headers.length ? `; headers: ${r.headers.join(', ')}` : ''})`,
                        )
                        .join(' · ')}
                    </>
                  )}
                </div>
                <details>
                  <summary>Operation details</summary>
                  <pre className="mono">
                    {operationDetails(op.rawOperation)}
                  </pre>
                </details>
              </div>
            </article>
          ))}
        </div>
      )}
      <p className="text-base-dark font-sans-3xs" style={{marginTop: 18}}>
        This directory is informational. It does not send partner requests,
        store credentials, or sign reports.
      </p>
    </Panel>
  );
}

export function ApiPage() {
  const remote = useRemote(signal => api.openapi(signal), []);
  return (
    <>
      <PageIntro eyebrow="For integrators" title="API directory">
        Browse the current OpenAPI document served by the agency. Partner
        reports are sent from partner systems using their own signing keys.
        <br />
        <a href="#partner-onboarding">Set up your first signed report</a>
      </PageIntro>
      <Panel title="Set up your first signed report">
        <div id="partner-onboarding">
          <p>
            Start with the agency before sending anything. Ask for the approved
            HTTPS staging origin, test case and report details, and confirmation
            that your partner account is approved, your key and data-sharing
            agreement are active, your partner type may send that report, and
            the person’s consent to your organization is active there. Do not
            test against production, a guessed address, or local data.
          </p>

          <h3>1. Register your public key</h3>
          <p>
            Generate an Ed25519 key pair inside your organization’s secure
            environment. Keep the private key under your control; never send it
            to the agency, put it in a browser, or include it in logs or source
            code. Send only the PEM-encoded public key through the agency’s
            approved channel. The agency must register it to your partner
            account and activate the account and agreement before requests can
            be accepted. The <code>keyid</code> is the lowercase hexadecimal
            SHA-256 fingerprint of the public key’s SubjectPublicKeyInfo DER
            encoding.
          </p>

          <h3>2. Sign the report and request</h3>
          <ul>
            <li>
              Build the report record from the fields in the OpenAPI schema,
              using only the test details the agency supplied. Do not include a
              Social Security number.
            </li>
            <li>
              Sign the RFC 8785 canonical JSON form of <code>record</code> with
              Ed25519. Put the Base64 signature beside the record in the JSON
              request body as <code>{'{ record, signature }'}</code>.
            </li>
            <li>
              Sign the HTTP request under RFC 9421 with Ed25519. Cover{' '}
              <code>@method</code>, the full <code>@target-uri</code>, and{' '}
              <code>content-digest</code>. Calculate the RFC 9530 SHA-256
              content digest over the exact body bytes you send. Include the key
              fingerprint, a fresh nonce of 16–128 characters, and creation and
              expiry times no more than 300 seconds apart. Use the same private
              key for both signatures.
            </li>
          </ul>

          <h3>3. Submit and check the result</h3>
          <p>
            Send the signed JSON with <code>POST</code> to{' '}
            <code>/v1/activity-certifications</code> for certified activity
            hours or <code>/v1/exemption-claims</code> for an exemption claim,
            at the staging origin the agency approved. A <code>201</code>{' '}
            response means the report was received as{' '}
            <code>pending_review</code>; it does not mean staff approved it or
            changed a benefit. For a retry, create a new signature with a fresh
            nonce. Never replay the same signed request.
          </p>
          <p>
            The agency does not provide a browser-based signer. Keep signing in
            your own server-side integration, and use the OpenAPI document below
            for the current field rules, response details, and refusal codes.
          </p>
        </div>
      </Panel>
      <Panel title="If the API refuses a report">
        <p>
          The submission endpoints document refusals with HTTP 401, 403, 422 or
          429. Read the response's <code>error</code>, any <code>code</code> or{' '}
          <code>details</code>, and the <code>checks</code> that explain which
          check failed. A 201 response means the report was received with status{' '}
          <code>pending_review</code>; staff still need to review it.
        </p>

        <h3>401 — Check the request signature</h3>
        <p>
          The request signature is missing, invalid, expired or already used.
          Sign the exact request again with the active Ed25519 key registered
          with the agency. Include the method and full URL in the signature; for
          a request with a body, include the SHA-256 digest of the exact body
          bytes. Use a fresh nonce (16–128 characters) and set{' '}
          <code>expires</code> no more than 300 seconds after{' '}
          <code>created</code>.
        </p>
        <ul>
          <li>
            <code>SIGNATURE_REQUIRED</code>: send the required{' '}
            <code>Signature</code> and <code>Signature-Input</code> headers.
          </li>
          <li>
            <code>SIGNATURE_COVERAGE</code> or <code>SIGNATURE_ALGORITHM</code>:
            cover the required request parts and use Ed25519.
          </li>
          <li>
            <code>SIGNATURE_TIME</code>: check the creation and expiry times,
            then sign with a fresh nonce.
          </li>
          <li>
            <code>DIGEST_MISMATCH</code>: calculate the digest from the exact
            bytes you send, then sign again.
          </li>
          <li>
            <code>KEY_NOT_ACTIVE</code>: ask the agency to register an active
            key. A revoked key cannot be reused.
          </li>
          <li>
            <code>SIGNATURE_MISMATCH</code>: check that the URL, body and
            signing key match the request.
          </li>
          <li>
            <code>REPLAYED</code>: do not resend the same signed request. Check
            your reports through the compliance endpoint if the person's consent
            is still active; otherwise ask the agency whether it was received.
            If another request is needed, sign it with a fresh nonce.
          </li>
        </ul>

        <h3>403 — Check the agreement or the person's consent</h3>
        <ul>
          <li>
            <code>DSA_REQUIRED</code>: ask the agency to put an active data
            sharing agreement in place for your organization.
          </li>
          <li>
            <code>PARTNER_NOT_APPROVED</code> or <code>PARTNER_SUSPENDED</code>:
            the agency has not approved your organization, or has suspended it.
            Ask the agency; reports are accepted again once it approves you.
          </li>
          <li>
            <code>PARTNER_TYPE_NOT_ALLOWED</code>: your partner type may not
            send this activity or exemption basis.{' '}
            <code>allowedPartnerTypes</code> lists the types that may.
          </li>
          <li>
            <code>CONSENT_REQUIRED</code>: the person has not given your
            organization consent, or that consent has ended. Ask the agency how
            the person can give or renew consent; send the report only after
            consent is active.
          </li>
        </ul>

        <h3>409 — A report you already sent</h3>
        <ul>
          <li>
            <code>DUPLICATE_REPORT</code>: the agency already has this report,
            either the same <code>reportId</code> or an identical record. Do not
            send it again. To change a report, send a new one with a new{' '}
            <code>reportId</code> and set <code>replacesReportId</code> to the
            old <code>reportId</code>.
          </li>
          <li>
            <code>ALREADY_REPLACED</code>: a newer report already replaced the
            one you named. Replace the newest one instead.
          </li>
          <li>
            <code>REPORT_ALREADY_APPROVED</code>: staff already approved the
            report you named, so it cannot be replaced. Contact the agency to
            correct it.
          </li>
        </ul>

        <h3>422 — Correct the report or its record signature</h3>
        <ul>
          <li>
            <code>RECORD_REQUIRED</code> or{' '}
            <code>RECORD_SIGNATURE_MISMATCH</code>: send a <code>record</code>{' '}
            and its Ed25519 <code>signature</code>, signed with the same key as
            the request. The record signature covers the RFC 8785 form of the
            record.
          </li>
          <li>
            For field errors, correct each item in <code>details</code>. Check
            required fields, allowed fields, program, dates, hours, certifying
            official, and—for Medicaid community service—the confirming contact.
            Activity dates must be real dates in the same month, and hours must
            be above 0 and no more than 744.
          </li>
          <li>
            <code>SOCIAL_SECURITY_NUMBER</code>: a free-text field appears to
            hold a Social Security number. Remove it. The agency does not take
            Social Security numbers from partners.
          </li>
          <li>
            <code>CANNOT_REPLACE_REPORT</code>: <code>replacesReportId</code>{' '}
            must name an earlier report from your organization for the same
            case, program and kind of report.
          </li>
          <li>
            For an activity-code error, use a code accepted for the selected
            program. The allowed code list is returned when available; the
            OpenAPI description distinguishes SNAP and Medicaid codes.
          </li>
          <li>
            <code>EXEMPTION_NOT_AVAILABLE</code> or an exemption-basis error:
            use a basis accepted for the selected program. The response may
            include the available bases; check the OpenAPI contract for each
            program's supported values.
          </li>
          <li>
            <code>STATEMENT_REQUIRED</code>: provide the required provider
            statement and set <code>providerStatementAttached</code> to{' '}
            <code>true</code>. This field confirms a statement exists; it does
            not upload the document.
          </li>
        </ul>

        <h3>429 — Wait, then sign a new request</h3>
        <p>
          The partner exceeded 100 requests in the last 60 seconds. Wait the
          number of seconds returned in the <code>Retry-After</code> header (and{' '}
          <code>retryAfterSeconds</code> in the JSON body) before trying again.
          Sign the retry with a fresh nonce; the refused request's nonce has
          already been used.
        </p>
      </Panel>
      <ApiSpecificationPanel
        data={remote.data}
        loading={remote.loading}
        error={remote.error}
        reload={remote.reload}
      />
    </>
  );
}
