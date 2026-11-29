-- Sprint 2: Catalog Data Foundation
-- Tables: categories, products, variants, skus, assets
-- Extends the Sprint 1 ERD (see docs/SPRINT_2.md). Cart_Items / Order_Items are Sprint 3.

create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ───────────────────────── categories ─────────────────────────
create table categories (
  id          integer generated always as identity primary key,
  parent_id   integer references categories(id) on delete restrict on update cascade,
  name        varchar(100) not null,
  slug        varchar(120) not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint categories_slug_key        unique (slug),
  constraint categories_slug_format     check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint categories_name_not_blank  check (length(trim(name)) > 0),
  constraint categories_not_self_parent check (parent_id is null or parent_id <> id)
);
create index categories_parent_id_idx on categories(parent_id);

-- Cycle prevention + "no active child under an inactive parent"
create or replace function categories_guard() returns trigger
language plpgsql as $$
declare parent_active boolean;
begin
  if new.parent_id is not null then
    if tg_op = 'UPDATE' and new.parent_id is distinct from old.parent_id then
      -- the new parent must not be one of this category's descendants
      if exists (
        with recursive d as (
          select id from categories where parent_id = new.id
          union all
          select c.id from categories c join d on c.parent_id = d.id
        )
        select 1 from d where id = new.parent_id
      ) then
        raise exception 'CATEGORY_CYCLE: a category cannot become its own ancestor' using errcode = 'P0001';
      end if;
    end if;

    select is_active into parent_active from categories where id = new.parent_id;
    if new.is_active and parent_active is not true then
      raise exception 'PARENT_INACTIVE: cannot have an active category under an inactive parent' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create trigger categories_guard_trg
  before insert or update of parent_id, is_active on categories
  for each row execute function categories_guard();

-- Deactivating a category deactivates its whole subtree (trigger recurses per child)
create or replace function categories_cascade_deactivate() returns trigger
language plpgsql as $$
begin
  update categories set is_active = false where parent_id = new.id and is_active;
  return null;
end $$;

create trigger categories_cascade_deactivate_trg
  after update of is_active on categories
  for each row when (old.is_active and not new.is_active)
  execute function categories_cascade_deactivate();

create trigger categories_updated_at before update on categories
  for each row execute function set_updated_at();

-- ───────────────────────── products ─────────────────────────
create table products (
  id              integer generated always as identity primary key,
  category_id     integer not null references categories(id) on delete restrict on update cascade,
  name            varchar(200) not null,
  slug            varchar(220) not null,
  description     text not null default '',
  status          varchar(20) not null default 'draft',
  specifications  jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint products_slug_key            unique (slug),
  constraint products_slug_format         check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint products_name_not_blank      check (length(trim(name)) > 0),
  constraint products_status_check        check (status in ('draft', 'published', 'archived')),
  constraint products_specifications_obj  check (jsonb_typeof(specifications) = 'object')
);
create index products_category_id_idx on products(category_id);
create index products_status_idx on products(status);

create trigger products_updated_at before update on products
  for each row execute function set_updated_at();

-- ───────────────────────── variants ─────────────────────────
-- A variant is one VALID option combination of a product, e.g. {"color":"black","size":"m"}.
-- A combination that does not exist simply has no row (no fake/zero-stock SKU).
create table variants (
  id             integer generated always as identity primary key,
  product_id     integer not null references products(id) on delete cascade on update cascade,
  option_values  jsonb not null,
  created_at     timestamptz not null default now(),
  constraint variants_option_values_check
    check (jsonb_typeof(option_values) = 'object' and option_values <> '{}'::jsonb),
  constraint variants_product_options_key unique (product_id, option_values),
  constraint variants_id_product_key      unique (id, product_id)   -- target of the composite FK from skus
);

-- ───────────────────────── skus ─────────────────────────
-- variant_id is NULL for a simple product that has no options.
-- The composite FK guarantees a SKU's variant belongs to the same product.
create table skus (
  id              integer generated always as identity primary key,
  product_id      integer not null references products(id) on delete cascade on update cascade,
  variant_id      integer,
  code            varchar(64) not null,
  price           numeric(12,2) not null,
  stock_quantity  integer not null default 0,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint skus_code_key          unique (code),
  constraint skus_code_format       check (code ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$'),
  constraint skus_price_nonneg      check (price >= 0),
  constraint skus_stock_nonneg      check (stock_quantity >= 0),
  constraint skus_variant_fk foreign key (variant_id, product_id)
    references variants(id, product_id) on delete cascade on update cascade
);
create index skus_product_id_idx on skus(product_id);
create index skus_variant_id_idx on skus(variant_id);

create trigger skus_updated_at before update on skus
  for each row execute function set_updated_at();

-- Publish rule: a product can only be 'published' while it has an active SKU
create or replace function products_publish_guard() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from skus where product_id = new.id and is_active) then
    raise exception 'PUBLISH_REQUIRES_ACTIVE_SKU: a product needs at least one active SKU to be published'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger products_publish_guard_trg
  before insert or update of status on products
  for each row when (new.status = 'published')
  execute function products_publish_guard();

-- ...and a published product cannot lose its last active SKU
create or replace function skus_last_active_guard() returns trigger
language plpgsql as $$
declare p_status text;
begin
  if old.is_active and (tg_op = 'DELETE' or not new.is_active) then
    select status into p_status from products where id = old.product_id;
    if found and p_status = 'published'
       and not exists (select 1 from skus where product_id = old.product_id and is_active and id <> old.id) then
      raise exception 'LAST_ACTIVE_SKU: a published product must keep at least one active SKU' using errcode = 'P0001';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger skus_last_active_guard_trg
  before update of is_active or delete on skus
  for each row execute function skus_last_active_guard();

-- ───────────────────────── assets (schema only; upload is Sprint 3) ─────────────────────────
create table assets (
  id           integer generated always as identity primary key,
  product_id   integer not null references products(id) on delete cascade on update cascade,
  variant_id   integer,
  storage_key  text not null,
  role         varchar(20) not null default 'gallery',
  alt_text     varchar(255) not null default '',
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  constraint assets_role_check       check (role in ('primary', 'gallery', 'swatch')),
  constraint assets_sort_order_check check (sort_order >= 0),
  constraint assets_variant_fk foreign key (variant_id, product_id)
    references variants(id, product_id) on delete cascade on update cascade
);
create index assets_product_id_idx on assets(product_id);

-- ───────────────────────── atomic "add SKU" ─────────────────────────
-- Finds-or-creates the variant for the option combination and inserts the SKU in ONE transaction,
-- so a duplicate SKU code never leaves an orphan variant behind.
create or replace function create_sku_with_variant(
  p_product_id    integer,
  p_option_values jsonb,
  p_code          text,
  p_price         numeric,
  p_stock         integer,
  p_is_active     boolean
) returns skus
language plpgsql as $$
declare
  v_variant_id integer;
  v_sku skus;
begin
  if not exists (select 1 from products where id = p_product_id) then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0001';
  end if;

  if p_option_values is not null and p_option_values <> '{}'::jsonb then
    insert into variants (product_id, option_values)
    values (p_product_id, p_option_values)
    on conflict (product_id, option_values) do nothing
    returning id into v_variant_id;

    if v_variant_id is null then
      select id into v_variant_id from variants
      where product_id = p_product_id and option_values = p_option_values;
    end if;
  end if;

  insert into skus (product_id, variant_id, code, price, stock_quantity, is_active)
  values (p_product_id, v_variant_id, p_code, p_price, p_stock, p_is_active)
  returning * into v_sku;

  return v_sku;
end $$;

-- ───────────────────────── access control ─────────────────────────
-- RLS on, no policies: anon/authenticated users cannot touch catalog tables directly.
-- All Sprint 2 writes go through the admin API, which uses the service-role key after checking users.role = 'admin'.
-- Public read policies are added in Sprint 3 (public catalog reads).
alter table categories enable row level security;
alter table products   enable row level security;
alter table variants   enable row level security;
alter table skus       enable row level security;
alter table assets     enable row level security;
