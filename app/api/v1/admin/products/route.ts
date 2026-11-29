import { withAvailability } from '@/lib/catalog';
import { json, mapDbError, parseBody, parseQuery, unwrap, withAdmin } from '@/lib/api';
import { productCreate, productListQuery } from '@/lib/schemas';

// POST /api/v1/admin/products — create a DRAFT product
export const POST = withAdmin(async (req, db) => {
  const body = await parseBody(req, productCreate);
  const data = unwrap(await db.from('products').insert({ ...body, status: 'draft' }).select().single());
  return json(201, { data });
});

// GET /api/v1/admin/products — admin product records with category, variants and SKUs
export const GET = withAdmin(async (req, db) => {
  const { status, category_id, limit, offset } = parseQuery(req, productListQuery);
  let q = db
    .from('products')
    .select('*, category:categories(id, name, slug, is_active), variants(*), skus(*)', { count: 'exact' })
    .order('id')
    .range(offset, offset + limit - 1);
  if (status) q = q.eq('status', status);
  if (category_id) q = q.eq('category_id', category_id);

  const { data, error, count } = await q;
  if (error) throw mapDbError(error);
  const items = (data ?? []).map((p: any) => ({ ...p, skus: (p.skus ?? []).map(withAvailability) }));
  return json(200, { data: items, meta: { total: count ?? items.length, limit, offset } });
});
