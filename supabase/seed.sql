-- Sprint 2 seed data. Idempotent: safe to run on a clean DB (supabase db reset) or re-run.
-- Demonstrates: 2-level category tree, 4 products (1 draft with no SKU),
-- a multi-variant product with one intentionally UNAVAILABLE combination (white / l),
-- a simple product with no variants, and one out-of-stock SKU.

-- Categories: level 1
insert into categories (name, slug, parent_id) values
  ('Western Wear', 'western-wear', null),
  ('Ethnic Wear',  'ethnic-wear',  null)
on conflict (slug) do nothing;

-- Categories: level 2
insert into categories (name, slug, parent_id)
select v.name, v.slug, p.id
from (values
  ('Tops',    'tops',    'western-wear'),
  ('Dresses', 'dresses', 'western-wear'),
  ('Kurtas',  'kurtas',  'ethnic-wear')
) as v(name, slug, parent_slug)
join categories p on p.slug = v.parent_slug
on conflict (slug) do nothing;

-- Products (all start as draft; published after their SKUs exist)
insert into products (category_id, name, slug, description)
select c.id, v.name, v.slug, v.description
from (values
  ('tops',    'Oversized Graphic Tee',    'oversized-graphic-tee',    'Soft cotton oversized tee with front graphic.'),
  ('dresses', 'Floral Summer Dress',      'floral-summer-dress',      'Lightweight floral midi dress.'),
  ('kurtas',  'Embroidered Lawn Kurta',   'embroidered-lawn-kurta',   'Everyday lawn kurta with neckline embroidery.'),
  ('tops',    'Linen Co-ord Set',         'linen-coord-set',          'Draft: linen shirt and trouser set, SKUs not added yet.')
) as v(cat_slug, name, slug, description)
join categories c on c.slug = v.cat_slug
on conflict (slug) do nothing;

-- Variants (valid combinations only).
-- Tee: black s/m/l, white s/m.  White / l is intentionally NOT created.
insert into variants (product_id, option_values)
select p.id, v.opts::jsonb
from (values
  ('oversized-graphic-tee', '{"color":"black","size":"s"}'),
  ('oversized-graphic-tee', '{"color":"black","size":"m"}'),
  ('oversized-graphic-tee', '{"color":"black","size":"l"}'),
  ('oversized-graphic-tee', '{"color":"white","size":"s"}'),
  ('oversized-graphic-tee', '{"color":"white","size":"m"}'),
  ('floral-summer-dress',   '{"size":"s"}'),
  ('floral-summer-dress',   '{"size":"m"}')
) as v(product_slug, opts)
join products p on p.slug = v.product_slug
on conflict (product_id, option_values) do nothing;

-- SKUs (price in store currency, numeric(12,2)).
-- TEE-BLK-L has stock 0 -> shown as out_of_stock. KURTA-001 has no variant (simple product).
insert into skus (product_id, variant_id, code, price, stock_quantity)
select p.id, vr.id, v.code, v.price, v.stock
from (values
  ('TEE-BLK-S',  'oversized-graphic-tee', '{"color":"black","size":"s"}', 1499.00, 25),
  ('TEE-BLK-M',  'oversized-graphic-tee', '{"color":"black","size":"m"}', 1499.00, 30),
  ('TEE-BLK-L',  'oversized-graphic-tee', '{"color":"black","size":"l"}', 1499.00,  0),
  ('TEE-WHT-S',  'oversized-graphic-tee', '{"color":"white","size":"s"}', 1549.00, 12),
  ('TEE-WHT-M',  'oversized-graphic-tee', '{"color":"white","size":"m"}', 1549.00, 18),
  ('DRESS-FLR-S','floral-summer-dress',   '{"size":"s"}',                 3299.00,  8),
  ('DRESS-FLR-M','floral-summer-dress',   '{"size":"m"}',                 3299.00,  6),
  ('KURTA-001',  'embroidered-lawn-kurta', null,                          2799.00, 15)
) as v(code, product_slug, opts, price, stock)
join products p on p.slug = v.product_slug
left join variants vr on vr.product_id = p.id and vr.option_values = v.opts::jsonb
on conflict (code) do nothing;

-- Publish the three products that now have active SKUs (linen-coord-set stays draft with no SKU)
update products set status = 'published'
where slug in ('oversized-graphic-tee', 'floral-summer-dress', 'embroidered-lawn-kurta')
  and status = 'draft';
