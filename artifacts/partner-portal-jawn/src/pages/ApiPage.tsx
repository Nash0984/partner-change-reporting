// For organizations that report for the people they help: how reporting works, how to send the first signed report,
// what a refusal means, and the live list of addresses.
import {useState} from 'react';
import {Link} from 'wouter';
import {useRemote} from '../useRemote';
import {api} from '../api';
import {parseApiSpecification, type ParsedApiOperation} from '../api-directory';
import {Check, Empty, ErrorState, Field, Loading} from '../components';
import {usePageTitle} from '../catalog';

function operationDetails(operation: Record<string, unknown>) {
  try {
    return (
      JSON.stringify(operation, null, 2) ?? 'Operation details unavailable.'
    );
  } catch {
    return 'Operation details unavailable.';
  }
}

/** What partners call comes first. The rest is listed because the agency's own pages use the same service. */
function isForPartners(op: ParsedApiOperation) {
  return (
    op.securitySchemes.some(scheme => scheme.startsWith('partner')) ||
    op.path.startsWith('/v1/partner')
  );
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
  const [filter, setFilter] = useState('');
  const [everything, setEverything] = useState(false);
  const parsed = !loading && !error ? parseApiSpecification(data) : null;
  const specError = error || (parsed && !parsed.ok ? parsed.error : '');
  const operations = parsed && parsed.ok ? parsed.operations : [];
  const partners = operations.filter(isForPartners);
  const wanted = filter.trim().toLowerCase();
  // A specification with nothing marked for partners is shown whole.
  const rows = (
    everything || partners.length === 0 ? operations : partners
  ).filter(op =>
    `${op.method} ${op.path} ${op.summary}`.toLowerCase().includes(wanted),
  );

  return (
    <section id="addresses" aria-labelledby="addresses-title">
      <h2 id="addresses-title">Addresses you can call</h2>
      <p>
        This list comes from the agency’s live service.
        {parsed &&
          parsed.ok &&
          ` It is ${parsed.title}, OpenAPI ${parsed.openapi}, version ${parsed.version}.`}
      </p>
      <p>
        <a
          className="usa-button usa-button--outline"
          href="/openapi.json"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="link-open-openapi"
        >
          Open raw specification
        </a>
      </p>
      {loading ? (
        <Loading label="Loading the addresses" />
      ) : specError ? (
        <ErrorState message={specError} retry={reload} />
      ) : operations.length === 0 ? (
        <Empty title="No API operations returned">
          The live specification did not include any paths.
        </Empty>
      ) : (
        <>
          <div className="partner-filter">
            <Field label="Find an address">
              <input
                type="search"
                value={filter}
                onChange={e => setFilter(e.target.value)}
                data-testid="input-api-filter"
              />
            </Field>
            {partners.length > 0 && partners.length < operations.length && (
              <Check
                checked={everything}
                onChange={e => setEverything(e.target.checked)}
                data-testid="checkbox-api-everything"
              >
                Also show the addresses the agency’s own pages use
              </Check>
            )}
          </div>
          <p role="status" data-testid="text-api-count">
            {rows.length === 1 ? '1 address' : `${rows.length} addresses`}
          </p>
          <div data-testid="list-api-operations">
            {rows.map((op, index) => (
              <article
                className="api-path"
                key={`${op.method}-${op.path}-${index}`}
                data-testid={`api-operation-${index}`}
              >
                <h3>
                  <span className="api-method">{op.method}</span>{' '}
                  <span className="api-route">{op.path}</span>
                </h3>
                <p>{op.summary}</p>
                <details>
                  <summary>
                    What to send and what comes back
                    <span className="usa-sr-only">
                      {' '}
                      for {op.method} {op.path}
                    </span>
                  </summary>
                  <dl className="api-facts">
                    <div>
                      <dt>Who can call it</dt>
                      <dd>
                        {op.securitySchemes.length > 0
                          ? op.securitySchemes.join(', ')
                          : 'Anyone. No signature is needed.'}
                      </dd>
                    </div>
                    {op.parameters.length > 0 && (
                      <div>
                        <dt>Parameters</dt>
                        <dd>
                          {op.parameters
                            .map(
                              p =>
                                `${p.name} (${p.location}${p.required ? ', required' : ''})`,
                            )
                            .join(', ')}
                        </dd>
                      </div>
                    )}
                    {op.requestBody && (
                      <div>
                        <dt>Request body</dt>
                        <dd>
                          {op.requestBody.contentTypes.join(', ') || 'JSON'}
                          {op.requestBody.required
                            ? ' (required)'
                            : ' (optional)'}
                          {op.requestBody.fields.length > 0 &&
                            `: ${op.requestBody.fields
                              .map(
                                f =>
                                  `${f.name}${f.required ? ', required' : ''} (${f.type})`,
                              )
                              .join('; ')}`}
                        </dd>
                      </div>
                    )}
                    {op.responses.length > 0 && (
                      <div>
                        <dt>Responses</dt>
                        <dd>
                          <ul>
                            {op.responses.map(answer => (
                              <li key={answer.status}>
                                {answer.status}: {answer.description}
                                {answer.headers.length > 0 &&
                                  `. Headers: ${answer.headers.join(', ')}`}
                              </li>
                            ))}
                          </ul>
                        </dd>
                      </div>
                    )}
                  </dl>
                  <pre
                    className="mono"
                    tabIndex={0}
                    role="region"
                    aria-label={`Full entry for ${op.method} ${op.path}`}
                  >
                    {operationDetails(op.rawOperation)}
                  </pre>
                </details>
              </article>
            ))}
          </div>
        </>
      )}
      <p>
        Nothing on this page sends a report, keeps a key or signs anything for
        you.
      </p>
    </section>
  );
}

const CONTENTS = [
  {id: 'how-it-works', title: 'How it works'},
  {id: 'join', title: 'Join'},
  {id: 'no-system', title: 'If you do not have a computer system'},
  {id: 'partner-onboarding', title: 'For the person who runs your system'},
  {id: 'refusals', title: 'If a report is refused'},
  {id: 'addresses', title: 'Addresses you can call'},
];

export function ApiPage() {
  const remote = useRemote(signal => api.openapi(signal), []);
  usePageTitle('Community partner reporting');
  return (
    <div className="public-width partner-page">
      <header>
        <h1 data-testid="heading-page">Community partner reporting</h1>
        <p className="usa-intro">
          Employers, schools, training programs, volunteer sites and community
          groups can send signed work-activity certifications and exemption
          claims to the agency from their own system. The person must consent,
          and agency staff review each report.
        </p>
        <p>
          This page is an integration guide, not an online reporting form.
          Partner account holders sign in and check report status in the Partner
          tab of the Benefits Companion mobile app.
        </p>
      </header>
      <nav className="partner-contents" aria-labelledby="contents-title">
        <h2 id="contents-title">On this page</h2>
        <ul>
          {CONTENTS.map(({id, title}) => (
            <li key={id}>
              <a href={`#${id}`}>{title}</a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="partner-body">
        <section id="how-it-works">
          <h2>How it works</h2>
          <ol className="partner-steps">
            <li>
              <strong>The agency approves you.</strong> You sign a data-sharing
              agreement, and the agency adds your organization.
            </li>
            <li>
              <strong>The person says yes.</strong> They choose you on{' '}
              <Link href="/consent">their own page</Link>, for as long as they
              want. They can stop it at any time.
            </li>
            <li>
              <strong>Your system sends a signed report.</strong> The signature
              proves that it came from you and that no one changed it.
            </li>
            <li>
              <strong>Agency staff review it.</strong> You can check whether
              they accepted it. You are not told which benefits the person gets.
            </li>
          </ol>
        </section>
        <section id="join">
          <h2>Join</h2>
          <p>
            Ask the agency to add your organization. It checks who you are,
            signs a data-sharing agreement with you, and records what kind of
            organization you are. That decides what you can report.
          </p>
        </section>
        <section id="no-system">
          <h2>If you do not have a computer system</h2>
          <p>
            Reports go from one computer system to another. You cannot type a
            report on this website. You can still help a person show their
            hours:
          </p>
          <ol className="partner-steps">
            <li>
              Write a letter or a time sheet. Give the person’s name, the dates,
              the hours, and what they did.
            </li>
            <li>Add your name, your job and a phone number. Sign it.</li>
            <li>
              Give it to the person. They send it to the agency before the last
              day on their notice.
            </li>
          </ol>
          <p>
            The person can see that last day, and more ways to answer, on{' '}
            <Link href="/consent">their own page</Link>.
          </p>
        </section>
        <section id="partner-onboarding">
          <h2>For the person who runs your computer system</h2>
          <p>Start with the agency before sending anything. Ask for:</p>
          <ul>
            <li>
              the approved HTTPS staging origin, a test case and the report
              details to use
            </li>
            <li>
              confirmation that your partner account is approved, and your key
              and data-sharing agreement are active
            </li>
            <li>
              confirmation that your partner type may send that report, and that
              the person’s consent to your organization is active there
            </li>
          </ul>
          <p>
            Do not test against production, a guessed address, or local data.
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
        </section>
        <section id="refusals">
          <h2>If a report is refused</h2>
          <p>
            The submission endpoints document refusals with HTTP 401, 403, 422
            or 429. Read the response's <code>error</code>, any{' '}
            <code>code</code> or <code>details</code>, and the{' '}
            <code>checks</code> that explain which check failed. A 201 response
            means the report was received with status{' '}
            <code>pending_review</code>; staff still need to review it.
          </p>
          <details className="partner-refusal">
            <summary>
              <h3>401: Check the request signature</h3>
            </summary>
            <p>
              The request signature is missing, invalid, expired or already
              used. Sign the exact request again with the active Ed25519 key
              registered with the agency. Include the method and full URL in the
              signature; for a request with a body, include the SHA-256 digest
              of the exact body bytes. Use a fresh nonce (16–128 characters) and
              set <code>expires</code> no more than 300 seconds after{' '}
              <code>created</code>.
            </p>
            <ul>
              <li>
                <code>SIGNATURE_REQUIRED</code>: send the required{' '}
                <code>Signature</code> and <code>Signature-Input</code> headers.
              </li>
              <li>
                <code>SIGNATURE_COVERAGE</code> or{' '}
                <code>SIGNATURE_ALGORITHM</code>: cover the required request
                parts and use Ed25519.
              </li>
              <li>
                <code>SIGNATURE_TIME</code>: check the creation and expiry
                times, then sign with a fresh nonce.
              </li>
              <li>
                <code>DIGEST_MISMATCH</code>: calculate the digest from the
                exact bytes you send, then sign again.
              </li>
              <li>
                <code>KEY_NOT_ACTIVE</code>: ask the agency to register an
                active key. A revoked key cannot be reused.
              </li>
              <li>
                <code>SIGNATURE_MISMATCH</code>: check that the URL, body and
                signing key match the request.
              </li>
              <li>
                <code>REPLAYED</code>: do not resend the same signed request.
                Check your reports through the compliance endpoint if the
                person's consent is still active; otherwise ask the agency
                whether it was received. If another request is needed, sign it
                with a fresh nonce.
              </li>
            </ul>
          </details>

          <details className="partner-refusal">
            <summary>
              <h3>403: Check the agreement or the person's consent</h3>
            </summary>
            <ul>
              <li>
                <code>DSA_REQUIRED</code>: ask the agency to put an active data
                sharing agreement in place for your organization.
              </li>
              <li>
                <code>PARTNER_NOT_APPROVED</code> or{' '}
                <code>PARTNER_SUSPENDED</code>: the agency has not approved your
                organization, or has suspended it. Ask the agency; reports are
                accepted again once it approves you.
              </li>
              <li>
                <code>PARTNER_TYPE_NOT_ALLOWED</code>: your partner type may not
                send this activity or exemption basis.{' '}
                <code>allowedPartnerTypes</code> lists the types that may.
              </li>
              <li>
                <code>CONSENT_REQUIRED</code>: the person has not given your
                organization consent, or that consent has ended. Ask the agency
                how the person can give or renew consent; send the report only
                after consent is active.
              </li>
            </ul>
          </details>

          <details className="partner-refusal">
            <summary>
              <h3>409: A report you already sent</h3>
            </summary>
            <ul>
              <li>
                <code>DUPLICATE_REPORT</code>: the agency already has this
                report, either the same <code>reportId</code> or an identical
                record. Do not send it again. To change a report, send a new one
                with a new <code>reportId</code> and set{' '}
                <code>replacesReportId</code> to the old <code>reportId</code>.
              </li>
              <li>
                <code>ALREADY_REPLACED</code>: a newer report already replaced
                the one you named. Replace the newest one instead.
              </li>
              <li>
                <code>REPORT_ALREADY_APPROVED</code>: staff already approved the
                report you named, so it cannot be replaced. Contact the agency
                to correct it.
              </li>
            </ul>
          </details>

          <details className="partner-refusal">
            <summary>
              <h3>422: Correct the report or its record signature</h3>
            </summary>
            <ul>
              <li>
                <code>RECORD_REQUIRED</code> or{' '}
                <code>RECORD_SIGNATURE_MISMATCH</code>: send a{' '}
                <code>record</code> and its Ed25519 <code>signature</code>,
                signed with the same key as the request. The record signature
                covers the RFC 8785 form of the record.
              </li>
              <li>
                For field errors, correct each item in <code>details</code>.
                Check required fields, allowed fields, program, dates, hours,
                certifying official and, for Medicaid community service, the
                confirming contact. Activity dates must be real dates in the
                same month, and hours must be above 0 and no more than 744.
              </li>
              <li>
                <code>SOCIAL_SECURITY_NUMBER</code>: a free-text field appears
                to hold a Social Security number. Remove it. The agency does not
                take Social Security numbers from partners.
              </li>
              <li>
                <code>CANNOT_REPLACE_REPORT</code>:{' '}
                <code>replacesReportId</code> must name an earlier report from
                your organization for the same case, program and kind of report.
              </li>
              <li>
                For an activity-code error, use a code accepted for the selected
                program. The allowed code list is returned when available; the
                OpenAPI description distinguishes SNAP and Medicaid codes.
              </li>
              <li>
                <code>EXEMPTION_NOT_AVAILABLE</code> or an exemption-basis
                error: use a basis accepted for the selected program. The
                response may include the available bases; check the OpenAPI
                contract for each program's supported values.
              </li>
              <li>
                <code>STATEMENT_REQUIRED</code>: provide the required provider
                statement and set <code>providerStatementAttached</code> to{' '}
                <code>true</code>. This field confirms a statement exists; it
                does not upload the document.
              </li>
            </ul>
          </details>

          <details className="partner-refusal">
            <summary>
              <h3>429: Wait, then sign a new request</h3>
            </summary>
            <p>
              The partner exceeded 100 requests in the last 60 seconds. Wait the
              number of seconds returned in the <code>Retry-After</code> header
              (and <code>retryAfterSeconds</code> in the JSON body) before
              trying again. Sign the retry with a fresh nonce; the refused
              request's nonce has already been used.
            </p>
          </details>
        </section>
        <ApiSpecificationPanel
          data={remote.data}
          loading={remote.loading}
          error={remote.error}
          reload={remote.reload}
        />
      </div>
    </div>
  );
}
