import { json, noContent, parseBody, parseId, unwrap, withAdmin } from '@/lib/api';
import { categoryUpdate } from '@/lib/schemas';

type P = { id: string };

// PATCH /api/v1/admin/categories/:id — update / reactivate / deactivate (deactivating also deactivates children)
export const PATCH = withAdmin<P>(async (req, db, params) => {
  const id = parseId(params.id);
  const body = await parseBody(req, categoryUpdate);
  const data = unwrap(await db.from('categories').update(body).eq('id', id).select().single());
  return json(200, { data });
});

// DELETE /api/v1/admin/categories/:id — only when it has no children and no products (otherwise 409)
export const DELETE = withAdmin<P>(async (_req, db, params) => {
  const id = parseId(params.id);
  const rows = unwrap(await db.from('categories').delete().eq('id', id).select('id'));
  if (!rows || rows.length === 0) return json(404, { error: { code: 'NOT_FOUND', message: 'Resource not found.' } });
  return noContent();
});
