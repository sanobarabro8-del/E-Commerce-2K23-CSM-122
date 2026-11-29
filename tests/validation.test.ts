import { describe, expect, it } from 'vitest';
import { availability, buildTree } from '../lib/catalog';
import { mapDbError } from '../lib/api';
import { categoryCreate, categoryUpdate, productCreate, productUpdate, skuCreate, skuUpdate } from '../lib/schemas';

describe('request validation', () => {
  it('product: requires name, slug and category; always starts as draft (status not accepted)', () => {
    expect(productCreate.safeParse({ name: 'A', slug: 'a', category_id: 1 }).success).toBe(true);
    expect(productCreate.safeParse({ slug: 'a', category_id: 1 }).success).toBe(false);
    expect(productCreate.safeParse({ name: 'A', category_id: 1 }).success).toBe(false);
    expect(productCreate.safeParse({ name: 'A', slug: 'a' }).success).toBe(false);
    expect(productCreate.safeParse({ name: 'A', slug: 'a', category_id: 1, status: 'published' }).success).toBe(false);
  });

  it('slug format is enforced', () => {
    for (const bad of ['Bad Slug', 'UPPER', 'a--b', '-a', 'a_b', '']) {
      expect(productCreate.safeParse({ name: 'A', slug: bad, category_id: 1 }).success).toBe(false);
    }
  });

  it('SKU: normalises code to upper case and options to lower case', () => {
    const r = skuCreate.parse({ code: ' tee-blk-m ', price: 1499, option_values: { Color: 'Black', SIZE: ' M ' } });
    expect(r.code).toBe('TEE-BLK-M');
    expect(r.option_values).toEqual({ color: 'black', size: 'm' });
    expect(r.stock_quantity).toBe(0);
    expect(r.is_active).toBe(true);
  });

  it('SKU: rejects negative price/stock, fractional stock, >2 decimals, bad code', () => {
    const ok = { code: 'A-1', price: 10, stock_quantity: 1 };
    expect(skuCreate.safeParse(ok).success).toBe(true);
    expect(skuCreate.safeParse({ ...ok, price: -1 }).success).toBe(false);
    expect(skuCreate.safeParse({ ...ok, price: 10.999 }).success).toBe(false);
    expect(skuCreate.safeParse({ ...ok, stock_quantity: -1 }).success).toBe(false);
    expect(skuCreate.safeParse({ ...ok, stock_quantity: 1.5 }).success).toBe(false);
    expect(skuCreate.safeParse({ ...ok, price: '10' }).success).toBe(false);
    expect(skuCreate.safeParse({ ...ok, code: 'bad code!' }).success).toBe(false);
    expect(skuCreate.safeParse({ ...ok, option_values: {} }).success).toBe(false);
  });

  it('PATCH bodies must contain at least one known field', () => {
    expect(skuUpdate.safeParse({}).success).toBe(false);
    expect(skuUpdate.safeParse({ stock_quantity: -3 }).success).toBe(false);
    expect(skuUpdate.safeParse({ stock_quantity: 0 }).success).toBe(true);
    expect(skuUpdate.safeParse({ code: 'NEW' }).success).toBe(false);
    expect(productUpdate.safeParse({}).success).toBe(false);
    expect(productUpdate.safeParse({ status: 'live' }).success).toBe(false);
    expect(productUpdate.safeParse({ status: 'archived' }).success).toBe(true);
    expect(categoryUpdate.safeParse({ is_active: false }).success).toBe(true);
    expect(categoryCreate.safeParse({ name: 'X', slug: 'x', parent_id: 0 }).success).toBe(false);
  });
});

describe('availability + category tree helpers', () => {
  it('derives availability', () => {
    expect(availability({ is_active: true, stock_quantity: 3 })).toBe('in_stock');
    expect(availability({ is_active: true, stock_quantity: 0 })).toBe('out_of_stock');
    expect(availability({ is_active: false, stock_quantity: 9 })).toBe('inactive');
  });

  it('builds a nested tree', () => {
    const tree = buildTree([
      { id: 1, parent_id: null },
      { id: 2, parent_id: 1 },
      { id: 3, parent_id: 2 },
      { id: 4, parent_id: null },
    ]);
    expect(tree.map((n) => n.id)).toEqual([1, 4]);
    expect(tree[0].children[0].children[0].id).toBe(3);
  });
});

describe('database error mapping (clear client errors, no tracebacks)', () => {
  it.each([
    ['duplicate key value violates unique constraint "skus_code_key"', 409, 'DUPLICATE_SKU_CODE'],
    ['duplicate key value violates unique constraint "products_slug_key"', 409, 'DUPLICATE_PRODUCT_SLUG'],
    ['duplicate key value violates unique constraint "categories_slug_key"', 409, 'DUPLICATE_CATEGORY_SLUG'],
    ['CATEGORY_CYCLE: a category cannot become its own ancestor', 422, 'CATEGORY_CYCLE'],
    ['PUBLISH_REQUIRES_ACTIVE_SKU: x', 409, 'PUBLISH_REQUIRES_ACTIVE_SKU'],
    ['new row violates check constraint "skus_stock_nonneg"', 422, 'NEGATIVE_STOCK'],
  ])('%s', (message, status, code) => {
    const e = mapDbError({ message });
    expect([e.status, e.code]).toEqual([status, code]);
  });

  it('maps foreign-key and unknown errors safely', () => {
    expect(mapDbError({ code: '23503', message: 'update or delete on table "products" violates foreign key constraint ... is still referenced from table' }).status).toBe(409);
    expect(mapDbError({ code: '23503', message: 'Key (category_id)=(9) is not present in table' }).status).toBe(422);
    const e = mapDbError({ code: 'XX000', message: 'secret internal stack trace' });
    expect(e.status).toBe(500);
    expect(e.message).not.toMatch(/secret/);
  });
});
