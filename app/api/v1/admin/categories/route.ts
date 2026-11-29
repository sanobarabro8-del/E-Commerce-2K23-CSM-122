import { buildTree } from '@/lib/catalog';
import { json, parseBody, unwrap, withAdmin } from '@/lib/api';
import { categoryCreate } from '@/lib/schemas';

// POST /api/v1/admin/categories — create a category
export const POST = withAdmin(async (req, db) => {
  const body = await parseBody(req, categoryCreate);
  const data = unwrap(await db.from('categories').insert(body).select().single());
  return json(201, { data });
});

// GET /api/v1/admin/categories — category tree (children nested)
export const GET = withAdmin(async (_req, db) => {
  const rows = unwrap(await db.from('categories').select('*').order('name'));
  return json(200, { data: buildTree(rows as any[]) });
});
