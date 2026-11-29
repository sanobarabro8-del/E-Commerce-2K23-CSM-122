import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { z, ZodTypeAny } from 'zod';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const noContent = () => new Response(null, { status: 204 });

export const errorResponse = (e: ApiError) =>
  json(e.status, { error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } });

// ── Database error -> clear client error (never a server traceback) ──
const RULES: Array<[RegExp, number, string, string]> = [
  [/products_slug_key/, 409, 'DUPLICATE_PRODUCT_SLUG', 'A product with this slug already exists.'],
  [/categories_slug_key/, 409, 'DUPLICATE_CATEGORY_SLUG', 'A category with this slug already exists.'],
  [/skus_code_key/, 409, 'DUPLICATE_SKU_CODE', 'A SKU with this code already exists.'],
  [/variants_product_options_key/, 409, 'DUPLICATE_VARIANT', 'This option combination already exists for the product.'],
  [/CATEGORY_CYCLE|categories_not_self_parent/, 422, 'CATEGORY_CYCLE', 'A category cannot become its own ancestor.'],
  [/PARENT_INACTIVE/, 422, 'PARENT_INACTIVE', 'An active category cannot be placed under an inactive parent.'],
  [/PUBLISH_REQUIRES_ACTIVE_SKU/, 409, 'PUBLISH_REQUIRES_ACTIVE_SKU', 'A product needs at least one active SKU to be published.'],
  [/LAST_ACTIVE_SKU/, 409, 'LAST_ACTIVE_SKU', 'A published product must keep at least one active SKU.'],
  [/PRODUCT_NOT_FOUND/, 404, 'NOT_FOUND', 'Product not found.'],
  [/skus_stock_nonneg/, 422, 'NEGATIVE_STOCK', 'Stock quantity cannot be negative.'],
  [/skus_price_nonneg/, 422, 'NEGATIVE_PRICE', 'Price cannot be negative.'],
];

type DbError = { code?: string; message?: string; details?: string | null };

export function mapDbError(err: DbError): ApiError {
  const text = `${err.message ?? ''} ${err.details ?? ''}`;
  for (const [re, status, code, message] of RULES) if (re.test(text)) return new ApiError(status, code, message);
  if (err.code === 'PGRST116') return new ApiError(404, 'NOT_FOUND', 'Resource not found.');
  if (err.code === '23503')
    return /still referenced/.test(text)
      ? new ApiError(409, 'IN_USE', 'This record is referenced by other records. Deactivate it instead of deleting it.')
      : new ApiError(422, 'INVALID_REFERENCE', 'A referenced record does not exist.');
  if (err.code === '23505') return new ApiError(409, 'DUPLICATE', 'A record with the same unique value already exists.');
  if (err.code === '23514') return new ApiError(422, 'CONSTRAINT_VIOLATION', 'A value violates a database rule.');
  if (err.code === '23502') return new ApiError(422, 'MISSING_FIELD', 'A required field is missing.');
  console.error('Unhandled database error', err);
  return new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
}

// ── Validation helpers ──
function validationError(issues: Array<{ path: Array<string | number>; message: string }>) {
  return new ApiError(
    422,
    'VALIDATION_ERROR',
    'Request validation failed.',
    issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
  );
}

export async function parseBody<S extends ZodTypeAny>(req: Request, schema: S): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw validationError(r.error.issues);
  return r.data;
}

export function parseQuery<S extends ZodTypeAny>(req: Request, schema: S): z.output<S> {
  const r = schema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!r.success) throw validationError(r.error.issues);
  return r.data;
}

export function parseId(value: string | undefined): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new ApiError(404, 'NOT_FOUND', 'Resource not found.');
  return n;
}

/** Throws a mapped ApiError if a Supabase call failed; otherwise returns its data. */
export function unwrap<T>(res: { data: T | null; error: DbError | null }): T {
  if (res.error) throw mapDbError(res.error);
  return res.data as T;
}

// ── Authentication + authorization (CAT06) ──
// 401: missing/invalid token. 403: valid user whose users.role is not 'admin'.
export async function authenticate(req: Request): Promise<SupabaseClient> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'A bearer token is required.');

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) throw new ApiError(401, 'INVALID_TOKEN', 'The token is invalid or expired.');

  const { data: profile, error: profileError } = await db.from('users').select('role').eq('id', data.user.id).maybeSingle();
  if (profileError || profile?.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'Administrator access is required.');
  return db;
}

/** Wraps a route handler: authenticates the admin first, then maps any thrown error to a JSON response. */
export function withAdmin<P extends Record<string, string> = Record<string, never>>(
  handler: (req: Request, db: SupabaseClient, params: P) => Promise<Response>,
) {
  return async (req: Request, ctx?: { params: Promise<P> }): Promise<Response> => {
    try {
      const db = await authenticate(req);
      const params = ctx ? await ctx.params : ({} as P);
      return await handler(req, db, params);
    } catch (e) {
      if (e instanceof ApiError) return errorResponse(e);
      console.error('Unhandled error', e);
      return errorResponse(new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.'));
    }
  };
}
