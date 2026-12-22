const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

export type OperationParameter = {
  name: string;
  location: string;
  required: boolean;
  type: string;
};

export type OperationField = {
  name: string;
  required: boolean;
  type: string;
};

export type OperationRequestSummary = {
  required: boolean;
  contentTypes: string[];
  fields: OperationField[];
};

export type OperationResponseSummary = {
  status: string;
  description: string;
  headers: string[];
};

export type ParsedApiOperation = {
  path: string;
  method: string;
  summary: string;
  securitySchemes: string[];
  parameters: OperationParameter[];
  requestBody: OperationRequestSummary | null;
  responses: OperationResponseSummary[];
  rawOperation: Record<string, unknown>;
};

export type ParsedApiSpecification =
  | {
      ok: true;
      title: string;
      openapi: string;
      version: string;
      operations: ParsedApiOperation[];
    }
  | {
      ok: false;
      error: string;
    };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function resolveRef(
  root: Record<string, unknown>,
  node: unknown,
  depth = 0,
): Record<string, unknown> | null {
  const record = asRecord(node);
  if (!record) return null;
  if (typeof record.$ref !== 'string' || depth > 8) return record;
  const ref = record.$ref;
  if (!ref.startsWith('#/')) return record;
  let current: unknown = root;
  for (const part of ref.slice(2).split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    const obj = asRecord(current);
    if (!obj || !(key in obj)) return record;
    current = obj[key];
  }
  return resolveRef(root, current, depth + 1) ?? record;
}

function schemaTypeLabel(
  root: Record<string, unknown>,
  schemaNode: unknown,
): string {
  const schema = resolveRef(root, schemaNode);
  if (!schema) return 'any';
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return `enum (${schema.enum.slice(0, 4).map(String).join(', ')}${schema.enum.length > 4 ? ', …' : ''})`;
  }
  if (typeof schema.type === 'string') {
    if (schema.type === 'array') {
      return `${schemaTypeLabel(root, schema.items)}[]`;
    }
    return typeof schema.format === 'string'
      ? `${schema.type} (${schema.format})`
      : schema.type;
  }
  if (Array.isArray(schema.oneOf) || Array.isArray(schema.anyOf)) {
    return 'one of multiple types';
  }
  if (asRecord(schema.properties)) return 'object';
  return 'any';
}

function extractFields(
  root: Record<string, unknown>,
  schemaNode: unknown,
): OperationField[] {
  const schema = resolveRef(root, schemaNode);
  if (!schema) return [];
  const properties = asRecord(schema.properties);
  if (!properties) return [];
  const requiredSet = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter(
          (item): item is string => typeof item === 'string',
        )
      : [],
  );
  return Object.entries(properties).map(([name, propSchema]) => ({
    name,
    required: requiredSet.has(name),
    type: schemaTypeLabel(root, propSchema),
  }));
}

function extractSecuritySchemes(
  operation: Record<string, unknown>,
  root: Record<string, unknown>,
): string[] {
  const raw = Array.isArray(operation.security)
    ? operation.security
    : Array.isArray(root.security)
      ? root.security
      : [];
  const names = new Set<string>();
  for (const entry of raw) {
    const rec = asRecord(entry);
    if (!rec) continue;
    for (const key of Object.keys(rec)) names.add(key);
  }
  return [...names];
}

function extractParameters(
  root: Record<string, unknown>,
  pathItem: Record<string, unknown>,
  operation: Record<string, unknown>,
): OperationParameter[] {
  const combined = [
    ...(Array.isArray(pathItem.parameters) ? pathItem.parameters : []),
    ...(Array.isArray(operation.parameters) ? operation.parameters : []),
  ];
  const seen = new Map<string, OperationParameter>();
  for (const rawParam of combined) {
    const param = resolveRef(root, rawParam);
    if (!param || typeof param.name !== 'string') continue;
    const location = typeof param.in === 'string' ? param.in : 'query';
    seen.set(`${location}:${param.name}`, {
      name: param.name,
      location,
      required: Boolean(param.required || location === 'path'),
      type: schemaTypeLabel(root, param.schema),
    });
  }
  return [...seen.values()];
}

function extractRequestBody(
  root: Record<string, unknown>,
  operation: Record<string, unknown>,
): OperationRequestSummary | null {
  const body = resolveRef(root, operation.requestBody);
  if (!body) return null;
  const content = asRecord(body.content);
  if (!content) return null;
  const contentTypes = Object.keys(content);
  const preferred =
    asRecord(content['application/json']) ??
    asRecord(content[contentTypes[0] ?? '']);
  const fields = preferred ? extractFields(root, preferred.schema) : [];
  return {
    required: Boolean(body.required),
    contentTypes,
    fields,
  };
}

function extractResponses(
  root: Record<string, unknown>,
  operation: Record<string, unknown>,
): OperationResponseSummary[] {
  const responses = asRecord(operation.responses);
  if (!responses) return [];
  return Object.entries(responses).map(([status, rawResponse]) => {
    const response = resolveRef(root, rawResponse);
    const headersRecord = asRecord(response?.headers);
    return {
      status,
      description:
        typeof response?.description === 'string' && response.description.trim()
          ? response.description.trim()
          : 'No response description provided.',
      headers: headersRecord ? Object.keys(headersRecord) : [],
    };
  });
}

export function parseApiSpecification(data: unknown): ParsedApiSpecification {
  const spec = asRecord(data);
  if (!spec) {
    return {
      ok: false,
      error:
        'The API directory could not read the OpenAPI specification returned by the server. Retry or inspect /openapi.json directly.',
    };
  }
  if (typeof spec.openapi !== 'string' || !spec.openapi.trim()) {
    return {
      ok: false,
      error:
        'The API specification is missing its OpenAPI version header and could not be read. Retry or inspect /openapi.json directly.',
    };
  }
  const paths = asRecord(spec.paths);
  if (!paths) {
    return {
      ok: false,
      error:
        'The API specification is missing a valid paths map and could not be read. Retry or inspect /openapi.json directly.',
    };
  }
  const info = asRecord(spec.info);
  const operations: ParsedApiOperation[] = [];
  for (const [path, rawPathItem] of Object.entries(paths)) {
    const pathItem = asRecord(rawPathItem);
    if (!pathItem) continue;
    for (const [method, rawOperation] of Object.entries(pathItem)) {
      if (!METHODS.includes(method.toLowerCase())) continue;
      const operation = asRecord(rawOperation) ?? {};
      operations.push({
        path,
        method: method.toUpperCase(),
        summary:
          typeof operation.summary === 'string' && operation.summary.trim()
            ? operation.summary.trim()
            : 'No summary available.',
        securitySchemes: extractSecuritySchemes(operation, spec),
        parameters: extractParameters(spec, pathItem, operation),
        requestBody: extractRequestBody(spec, operation),
        responses: extractResponses(spec, operation),
        rawOperation: operation,
      });
    }
  }
  return {
    ok: true,
    title:
      typeof info?.title === 'string' && info.title.trim()
        ? info.title.trim()
        : 'Live API specification',
    openapi: spec.openapi.trim(),
    version:
      typeof info?.version === 'string' && info.version.trim()
        ? info.version.trim()
        : '—',
    operations,
  };
}
