import { withAvailability } from '@/lib/catalog';
import { json, noContent, parseBody, parseId, unwrap, withAdmin } from '@/lib/api';
import { skuUpdate } from '@/lib/schemas';

type P = { id: string };

// PATCH /api/v1/admin/skus/:id — update price, stock (absolute value, never negative) or active status
export const PATCH = withAdmin<P>(async (req, db, params) => {
  const id = parseId(params.id);
  const body = await parseBody(req, skuUpdate);
  const sku = unwrap(await db.from('skus').update(body).eq('id', id).select().single()) as {
    is_active: boolean;
    stock_quantity: number;
  };
  return json(200, { data: withAvailability(sku) });
});

// DELETE /api/v1/admin/skus/:id — blocked (409) once referenced by carts/orders (Sprint 3); deactivate instead
export const DELETE = withAdmin<P>(async (_req, db, params) => {
  const id = parseId(params.id);
  const rows = unwrap(await db.from('skus').delete().eq('id', id).select('id'));
  if (!rows || rows.length === 0) return json(404, { error: { code: 'NOT_FOUND', message: 'Resource not found.' } });
  return noContent();
});
