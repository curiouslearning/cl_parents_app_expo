// Pure envelope + operation validation. No side effects, no platform imports —
// kept dependency-free so it is trivially unit-testable. Callers (ingest.ts) are
// responsible for logging the structured skip/warning/reject lines.

import { CrCollection, CrEventPayload, CrOp } from './types';

const COLLECTIONS: readonly CrCollection[] = [
  'summary_data',
  'user_sessions_data',
];
const OPS: readonly CrOp[] = ['add', 'replace'];
const MAX_BYTES = 64 * 1024; // 64 KB per message
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FieldSkip {
  field: string;
  reason: string;
}

export interface ValidationResult {
  valid: boolean;
  reason?: string; // set when valid === false
  payload?: CrEventPayload; // cleaned payload (invalid options pruned)
  skippedFields: FieldSkip[];
  warnings: string[];
}

export function isUuid(s: unknown): boolean {
  return typeof s === 'string' && UUID_RE.test(s);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

// UTF-8 byte length without relying on Buffer (unavailable in RN).
function utf8ByteLength(s: string): number {
  try {
    return encodeURIComponent(s).replace(/%[0-9A-Fa-f]{2}/g, 'x').length;
  } catch {
    return s.length;
  }
}

function fail(reason: string): ValidationResult {
  return { valid: false, reason, skippedFields: [], warnings: [] };
}

export function validateEnvelope(raw: unknown): ValidationResult {
  if (!isPlainObject(raw)) return fail('payload is not an object');

  // 1. Required fields present and correctly typed.
  if (!isUuid(raw.payload_id)) return fail('payload_id is not a UUID');
  if (typeof raw.cr_user_id !== 'string') return fail('cr_user_id is not a string');
  if (typeof raw.sub_app_id !== 'string' || raw.sub_app_id.length === 0)
    return fail('sub_app_id is missing');
  if (raw.payload_version !== 1) return fail('payload_version must be 1');
  if (typeof raw.collection !== 'string') return fail('collection is not a string');
  if (typeof raw.timestamp !== 'string' || Number.isNaN(Date.parse(raw.timestamp)))
    return fail('timestamp is not a parseable date');
  if (!isPlainObject(raw.data)) return fail('data is not an object');

  // 2. Collection whitelist.
  if (!COLLECTIONS.includes(raw.collection as CrCollection))
    return fail(`unknown collection: ${raw.collection}`);
  const collection = raw.collection as CrCollection;

  // 3. Size guard (serialized envelope).
  let serialized = '';
  try {
    serialized = JSON.stringify(raw);
  } catch {
    return fail('payload is not JSON-serializable');
  }
  if (utf8ByteLength(serialized) > MAX_BYTES) return fail('payload exceeds 64 KB');

  const skippedFields: FieldSkip[] = [];
  const warnings: string[] = [];
  const cleanedData: Record<string, unknown> = { ...(raw.data as Record<string, unknown>) };
  let cleanedOptions: Record<string, CrOp> | undefined;

  if (collection === 'user_sessions_data') {
    // 4. options ignored for session events (append-only).
    if (isPlainObject(raw.options) && Object.keys(raw.options).length > 0) {
      warnings.push(`options ignored for ${collection}`);
    }
  } else {
    // summary_data: validate every op per-field; invalid entries are skipped
    // (the field is dropped from both data and options), never fatal.
    cleanedOptions = {};
    const rawOptions = isPlainObject(raw.options) ? raw.options : {};
    for (const [field, op] of Object.entries(rawOptions)) {
      if (op !== 'add' && op !== 'replace') {
        skippedFields.push({ field, reason: `unknown op: ${String(op)}` });
        delete cleanedData[field];
        continue;
      }
      if (op === 'add' && !isFiniteNumber(cleanedData[field])) {
        skippedFields.push({ field, reason: 'add requires a finite number' });
        delete cleanedData[field];
        continue;
      }
      if (!OPS.includes(op as CrOp)) {
        skippedFields.push({ field, reason: `unknown op: ${String(op)}` });
        delete cleanedData[field];
        continue;
      }
      cleanedOptions[field] = op as CrOp;
    }
  }

  const payload: CrEventPayload = {
    payload_id: raw.payload_id as string,
    cr_user_id: raw.cr_user_id as string,
    sub_app_id: raw.sub_app_id as string,
    payload_version: 1,
    collection,
    timestamp: raw.timestamp as string,
    data: cleanedData,
    ...(cleanedOptions ? { options: cleanedOptions } : {}),
  };

  return { valid: true, payload, skippedFields, warnings };
}
