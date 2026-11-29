import { json, noContent, parseBody, parseId, unwrap, withAdmin } from '@/lib/api';
import { productUpdate } from '@/lib/schemas';

type P = { id: string };

// PATCH /api/v1/admin/products/:id — update content, category or status (publish needs an active SKU)
export const PATCH = withAdmin<P>(async (req, db, params) => {
  const id = parseId(params.id);
  const body = await parseBody(req, productUpdate);
  const data = unwrap(await db.from('products').update(body).eq('id', id).select().single());
  return json(200, { data });
});

// DELETE /api/v1/admin/products/:id — removes the product with its variants/SKUs (blocked once referenced by orders in Sprint 3)
export const DELETE = withAdmin<P>(async (_req, db, params) => {
  const id = parseId(params.id);
  const rows = unwrap(await db.from('products').delete().eq('id', id).select('id'));
  if (!rows || rows.length === 0) return json(404, { error: { code: 'NOT_FOUND', message: 'Resource not found.' } });
  return noContent();
});
