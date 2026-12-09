import { useRemote, safeText } from "../useRemote";
import { api } from "../api";
import { Empty, ErrorState, Loading, PageIntro, Panel } from "../components";

type ApiOperation = { summary?: string; description?: string; security?: unknown[] };
const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];
export function ApiPage() {
  const remote = useRemote(() => api.openapi(), []);
  const data = remote.data as Record<string, unknown> | null;
  const paths = data?.paths && typeof data.paths === "object" ? data.paths as Record<string, Record<string, ApiOperation>> : {};
  const rows = Object.entries(paths).flatMap(([path, methods]) => Object.entries(methods || {}).filter(([method]) => METHODS.includes(method.toLowerCase())).map(([method, operation]) => ({ path, method: method.toUpperCase(), operation })));
  return <><PageIntro eyebrow="For integrators" title="API directory">Browse the current OpenAPI document served by the agency. Partner reports are sent from partner systems using their own signing keys.</PageIntro>
    <Panel title={safeText((data?.info as Record<string, unknown> | undefined)?.title, "Live API specification")} subtitle={data ? `OpenAPI ${safeText(data.openapi)} · version ${safeText((data.info as Record<string, unknown> | undefined)?.version)}` : "Loaded directly from the service."} action={<a className="button secondary compact" href="/openapi.json" target="_blank" rel="noopener noreferrer" data-testid="link-open-openapi">Open raw specification</a>}>
      {remote.loading ? <Loading /> : remote.error ? <ErrorState message={remote.error} retry={remote.reload} /> : rows.length === 0 ? <Empty title="No API operations returned">The live specification did not include any paths.</Empty> : <div data-testid="list-api-operations">{rows.map(({ path, method, operation }, index) => <article className="api-path" key={`${method}-${path}`} data-testid={`api-operation-${index}`}><span className="api-method">{method}</span><div><div className="api-route">{path}</div><p className="table-note">{safeText(operation.summary, "No summary available.")}</p><details><summary>Operation details</summary><pre className="mono">{JSON.stringify(operation, null, 2)}</pre></details></div></article>)}</div>}
      <p className="table-note" style={{ marginTop: 18 }}>This directory is informational. It does not send partner requests, store credentials, or sign reports.</p>
    </Panel>
  </>;
}
