// Model / integrity tests. They run the real migration + seed in a throw-away schema
// of a real Postgres database (TEST_DATABASE_URL), so constraints and triggers are tested, not mocked.
import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const SCHEMA = `sprint2_test_${process.pid}`;
const migration = readFileSync('supabase/migrations/20261201000000_sprint2_catalog.sql', 'utf8');
const seed = readFileSync('supabase/seed.sql', 'utf8');

let db: Client;

/** Runs a statement and returns the Postgres error (code + message) instead of throwing. */
async function fails(sql: string, params: unknown[] = []) {
  await db.query('savepoint t');
  try {
    await db.query(sql, params);
    await db.query('release savepoint t');
    return null;
  } catch (e: any) {
    await db.query('rollback to savepoint t');
    return { code: e.code as string, message: e.message as string };
  }
}
const one = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0];
const catId = async (slug: string) => (await one('select id from categories where slug=$1', [slug])).id as number;
const prodId = async (slug: string) => (await one('select id from products where slug=$1', [slug])).id as number;

beforeAll(async () => {
  db = new Client({ connectionString: URL });
  await db.connect();
  await db.query(`drop schema if exists ${SCHEMA} cascade; create schema ${SCHEMA}; set search_path = ${SCHEMA}`);
  await db.query(migration);
  await db.query(seed);
});

afterAll(async () => {
  await db.query('rollback').catch(() => {});
  await db.query(`drop schema if exists ${SCHEMA} cascade`);
  await db.end();
});

// every test runs inside a transaction that is rolled back, so tests never affect each other
beforeEach(async () => {
  await db.query('rollback').catch(() => {});
  await db.query('begin');
});

describe('seed data', () => {
  it('has a 2-level category tree, >=3 products, >=4 SKUs', async () => {
    expect((await one('select count(*)::int n from categories where parent_id is not null')).n).toBeGreaterThanOrEqual(1);
    expect((await one('select count(*)::int n from categories where parent_id is null')).n).toBeGreaterThanOrEqual(2);
    expect((await one('select count(*)::int n from products')).n).toBeGreaterThanOrEqual(3);
    expect((await one('select count(*)::int n from skus')).n).toBeGreaterThanOrEqual(4);
  });

  it('has a multi-variant product whose unavailable combination has no variant and no SKU', async () => {
    const tee = await prodId('oversized-graphic-tee');
    expect((await one('select count(*)::int n from variants where product_id=$1', [tee])).n).toBeGreaterThan(1);
    const missing = await one(`select count(*)::int n from variants where product_id=$1 and option_values='{"color":"white","size":"l"}'`, [tee]);
    expect(missing.n).toBe(0);
    expect((await one(`select count(*)::int n from skus where code='TEE-WHT-L'`)).n).toBe(0);
  });
});

describe('product and SKU creation (required fields)', () => {
  it('creates a product as draft by default and adds a SKU with its variant', async () => {
    const cat = await catId('tops');
    const p = await one(`insert into products (category_id, name, slug) values ($1,'Test Top','test-top') returning *`, [cat]);
    expect(p.status).toBe('draft');
    const sku = await one(`select * from create_sku_with_variant($1,'{"color":"red","size":"m"}'::jsonb,'TST-RED-M',999.5,4,true)`, [p.id]);
    expect(sku.code).toBe('TST-RED-M');
    expect(sku.variant_id).not.toBeNull();
    expect(Number(sku.price)).toBe(999.5);
  });

  it('rejects a product without a name / category', async () => {
    const cat = await catId('tops');
    expect((await fails(`insert into products (category_id, slug) values ($1,'x')`, [cat]))?.code).toBe('23502');
    expect((await fails(`insert into products (name, slug) values ('X','x')`))?.code).toBe('23502');
  });

  it('rejects an invalid product status', async () => {
    const cat = await catId('tops');
    expect((await fails(`insert into products (category_id,name,slug,status) values ($1,'X','x','live')`, [cat]))?.code).toBe('23514');
  });

  it('does not create a SKU for a product that does not exist', async () => {
    const e = await fails(`select * from create_sku_with_variant(999999,null,'GHOST-1',10,1,true)`);
    expect(e?.message).toMatch(/PRODUCT_NOT_FOUND/);
  });
});

describe('duplicate rejection', () => {
  it('rejects duplicate product slug', async () => {
    const cat = await catId('tops');
    const e = await fails(`insert into products (category_id,name,slug) values ($1,'Dup','oversized-graphic-tee')`, [cat]);
    expect(e?.code).toBe('23505');
    expect(e?.message).toMatch(/products_slug_key/);
  });

  it('rejects duplicate category slug', async () => {
    const e = await fails(`insert into categories (name,slug) values ('Tops again','tops')`);
    expect(e?.code).toBe('23505');
    expect(e?.message).toMatch(/categories_slug_key/);
  });

  it('rejects duplicate SKU code and leaves no orphan variant behind', async () => {
    const p = await prodId('floral-summer-dress');
    const before = (await one('select count(*)::int n from variants where product_id=$1', [p])).n;
    const e = await fails(`select * from create_sku_with_variant($1,'{"size":"xl"}'::jsonb,'DRESS-FLR-S',100,1,true)`, [p]);
    expect(e?.code).toBe('23505');
    expect(e?.message).toMatch(/skus_code_key/);
    expect((await one('select count(*)::int n from variants where product_id=$1', [p])).n).toBe(before);
  });

  it('rejects the same option combination twice for one product', async () => {
    const p = await prodId('oversized-graphic-tee');
    const e = await fails(`insert into variants (product_id, option_values) values ($1,'{"size":"s","color":"black"}')`, [p]);
    expect(e?.message).toMatch(/variants_product_options_key/);
  });

  it('rejects slug / SKU code with invalid format', async () => {
    const cat = await catId('tops');
    expect((await fails(`insert into products (category_id,name,slug) values ($1,'X','Bad Slug')`, [cat]))?.code).toBe('23514');
    const p = await prodId('floral-summer-dress');
    expect((await fails(`insert into skus (product_id,code,price) values ($1,'lower-case',1)`, [p]))?.code).toBe('23514');
  });
});

describe('category hierarchy', () => {
  it('prevents a category being its own parent', async () => {
    const tops = await catId('tops');
    expect((await fails('update categories set parent_id=id where id=$1', [tops]))?.code).toBe('23514');
  });

  it('prevents cycles through descendants (A -> B -> C, then A under C)', async () => {
    await db.query(`insert into categories (name,slug) values ('A','cyc-a')`);
    await db.query(`insert into categories (name,slug,parent_id) select 'B','cyc-b',id from categories where slug='cyc-a'`);
    await db.query(`insert into categories (name,slug,parent_id) select 'C','cyc-c',id from categories where slug='cyc-b'`);
    const e = await fails(`update categories set parent_id=(select id from categories where slug='cyc-c') where slug='cyc-a'`);
    expect(e?.message).toMatch(/CATEGORY_CYCLE/);
  });

  it('allows a valid re-parent', async () => {
    const e = await fails(`update categories set parent_id=(select id from categories where slug='ethnic-wear') where slug='tops'`);
    expect(e).toBeNull();
  });

  it('deactivating a parent deactivates all its descendants', async () => {
    await db.query(`update categories set is_active=false where slug='western-wear'`);
    const rows = (await db.query(`select slug, is_active from categories where slug in ('western-wear','tops','dresses','ethnic-wear')`)).rows;
    const by = Object.fromEntries(rows.map((r) => [r.slug, r.is_active]));
    expect(by).toEqual({ 'western-wear': false, tops: false, dresses: false, 'ethnic-wear': true });
  });

  it('rejects an active child under an inactive parent', async () => {
    await db.query(`update categories set is_active=false where slug='ethnic-wear'`);
    const e = await fails(`insert into categories (name,slug,parent_id) select 'New','new-kurta',id from categories where slug='ethnic-wear'`);
    expect(e?.message).toMatch(/PARENT_INACTIVE/);
  });

  it('refuses to delete a category that still has children or products (FK RESTRICT)', async () => {
    expect((await fails(`delete from categories where slug='western-wear'`))?.code).toBe('23503');
    expect((await fails(`delete from categories where slug='tops'`))?.code).toBe('23503');
  });
});

describe('money and stock rules', () => {
  it('uses exact numeric for price, never floating point', async () => {
    const r = await one(`select data_type, numeric_scale from information_schema.columns where table_schema=$1 and table_name='skus' and column_name='price'`, [SCHEMA]);
    expect(r.data_type).toBe('numeric');
    expect(Number(r.numeric_scale)).toBe(2);
  });

  it('rejects negative stock on insert and on update', async () => {
    const p = await prodId('floral-summer-dress');
    expect((await fails(`insert into skus (product_id,code,price,stock_quantity) values ($1,'NEG-1',10,-1)`, [p]))?.message).toMatch(/skus_stock_nonneg/);
    expect((await fails(`update skus set stock_quantity=-5 where code='DRESS-FLR-S'`))?.message).toMatch(/skus_stock_nonneg/);
  });

  it('rejects negative price', async () => {
    const p = await prodId('floral-summer-dress');
    expect((await fails(`insert into skus (product_id,code,price) values ($1,'NEG-2',-1)`, [p]))?.message).toMatch(/skus_price_nonneg/);
  });

  it('allows two SKUs to share the same price', async () => {
    const r = await one(`select count(distinct code)::int n from skus where price = 1499.00`);
    expect(r.n).toBeGreaterThan(1);
  });

  it('keeps an out-of-stock SKU (stock 0) as a row, not deleted', async () => {
    const r = await one(`select stock_quantity, is_active from skus where code='TEE-BLK-L'`);
    expect(r).toEqual({ stock_quantity: 0, is_active: true });
  });
});

describe('variant / SKU integrity', () => {
  it('a SKU cannot point to a variant of a different product', async () => {
    const dress = await prodId('floral-summer-dress');
    const teeVariant = (await one(`select id from variants where option_values='{"color":"black","size":"s"}'`)).id;
    const e = await fails(`insert into skus (product_id,variant_id,code,price) values ($1,$2,'CROSS-1',10)`, [dress, teeVariant]);
    expect(e?.code).toBe('23503');
  });

  it('supports a simple product with no variant', async () => {
    expect((await one(`select variant_id from skus where code='KURTA-001'`)).variant_id).toBeNull();
  });
});

describe('publish rules', () => {
  it('a draft product may have no SKU', async () => {
    const r = await one(`select status, (select count(*)::int from skus s where s.product_id=p.id) n from products p where slug='linen-coord-set'`);
    expect(r).toEqual({ status: 'draft', n: 0 });
  });

  it('cannot publish a product that has no active SKU', async () => {
    const e = await fails(`update products set status='published' where slug='linen-coord-set'`);
    expect(e?.message).toMatch(/PUBLISH_REQUIRES_ACTIVE_SKU/);
  });

  it('can publish after an active SKU is added', async () => {
    const p = await prodId('linen-coord-set');
    await db.query(`select * from create_sku_with_variant($1,null,'LINEN-1',5999,3,true)`, [p]);
    expect(await fails(`update products set status='published' where id=$1`, [p])).toBeNull();
  });

  it('a published product cannot lose its last active SKU (deactivate or delete)', async () => {
    expect((await fails(`update skus set is_active=false where code='KURTA-001'`))?.message).toMatch(/LAST_ACTIVE_SKU/);
    expect((await fails(`delete from skus where code='KURTA-001'`))?.message).toMatch(/LAST_ACTIVE_SKU/);
  });

  it('deactivating one of several SKUs is fine', async () => {
    expect(await fails(`update skus set is_active=false where code='TEE-BLK-S'`)).toBeNull();
  });

  it('deleting a whole published product still works (cascade)', async () => {
    expect(await fails(`delete from products where slug='embroidered-lawn-kurta'`)).toBeNull();
    expect((await one(`select count(*)::int n from skus where code='KURTA-001'`)).n).toBe(0);
  });
});
