import { withAvailability } from '@/lib/catalog';
import { json, parseBody, parseId, unwrap, withAdmin } from '@/lib/api';
import { skuCreate } from '@/lib/schemas';

type P = { id: string };

// POST /api/v1/admin/products/:id/skus — add a SKU (creates the variant for option_values if needed, atomically)
export const POST = withAdmin<P>(async (req, db, params) => {
  const productId = parseId(params.id);
  const b = await parseBody(req, skuCreate);
  const sku = unwrap(
    await db
      .rpc('create_sku_with_variant', {
        p_product_id: productId,
        p_option_values: b.option_values ?? null,
        p_code: b.code,
        p_price: b.price,
        p_stock: b.stock_quantity,
        p_is_active: b.is_active,
      })
      .single(),
  ) as { is_active: boolean; stock_quantity: number };
  return json(201, { data: { ...withAvailability(sku), option_values: b.option_values ?? null } });
});
