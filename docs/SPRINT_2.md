# E-Commerce SDLC Assignment — Sprint 2: Catalog Data Foundation

**Project:** Girls' Fashion Clothing E-Commerce Platform
**Course:** E-Commerce — Department of Computer Science / AI, University of Sindh, Jamshoro
**Sprint:** 2 — Catalog Data Foundation (15 days)
**Document Path:** `/docs/SPRINT_2.md`

---

## 1. Sprint goal and scope boundary

**Goal:** the system persists categories, products, variants and SKUs without losing identity, relationship, price or inventory meaning, and an authenticated administrator can manage them.

| In scope (built in Sprint 2) | Out of scope (Sprint 3 or later) |
|---|---|
| Category tree with stable ids and unique slugs (CAT01) | Dynamic specifications (validation rule only, see §3) |
| Product create/edit with status and category (CAT02) | Asset upload (table exists, no endpoints) |
| Variants and SKUs with unique code, price, stock, availability (CAT03, CAT04) | Public catalog search / public catalog reads |
| Database constraints, migrations, seed data (CAT05) | Publication workflows beyond the single publish rule |
| Authenticated admin API (CAT06) | Cart, checkout, payment (Stripe), orders, shipping |
| Focused automated tests | |

Cart and order tables are **not** created in this sprint; the model only prepares the connection (§3).

---

## 2. Sprint 1 decisions reused or changed

| Sprint 1 decision | Sprint 2 status | Reason |
|---|---|---|
| Stack: Supabase (PostgreSQL, Auth, Storage), Next.js | **Reused.** Admin API = Next.js route handlers; migrations = Supabase SQL migrations | No new infrastructure |
| `USERS.role` and Supabase Auth ids (uuid) | **Reused.** Admin = `users.role = 'admin'` | Authorization source already defined in Sprint 1 |
| Row Level Security as privacy mechanism | **Reused.** RLS enabled on all catalog tables; no public policy yet | Direct client access is denied until Sprint 3 adds read policies |
| `CATEGORIES` (id, name, slug) | **Extended:** + `parent_id`, `is_active`, timestamps | CAT01 needs a tree and deactivation |
| `PRODUCTS` (…, `base_price`, `image_url`) | **Changed:** + `slug`, `status`, `specifications`, `updated_at`; **removed** `base_price` and `image_url` | Price lives on the SKU (single source of truth); images move to `ASSETS` |
| `PRODUCT_VARIANTS` (size, color, sku, price, stock in one table) | **Split into `VARIANTS` + `SKUS`** | Manual requires variant (option combination) and SKU (sellable record: code, price, stock) as separate entities |
| `CART_ITEMS.variant_id`, `ORDER_ITEMS.variant_id` | **Planned change:** both will reference `SKUS.id` as `sku_id` in Sprint 3 | The SKU is what a shopper buys. Sprint 1 had no separate `CARTS` table (cart rows belong to `USERS`); this is kept |
| `ORDER_ITEMS.unit_price` price snapshot | **Reused** | Protects orders from later price changes (§5, Q7) |
| Stock tracked per size/colour | **Reused**, now `SKUS.stock_quantity` with a `>= 0` constraint | CAT05 |

---

## 3. Updated ERD and data dictionary

```mermaid
erDiagram
    USERS ||--o{ CART_ITEMS : owns
    USERS ||--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    CATEGORIES ||--o{ CATEGORIES : "parent of"
    CATEGORIES ||--o{ PRODUCTS : contains
    PRODUCTS ||--o{ VARIANTS : has
    VARIANTS ||--o{ SKUS : materializes
    PRODUCTS ||--o{ SKUS : sold_as
    PRODUCTS ||--o{ ASSETS : displays
    VARIANTS ||--o{ ASSETS : "illustrated by"
    SKUS ||--o{ CART_ITEMS : "selected as (Sprint 3)"
    SKUS ||--o{ ORDER_ITEMS : "sold as (Sprint 3)"

    CATEGORIES {
        int id PK
        int parent_id FK "nullable, self reference"
        varchar name
        varchar slug UK
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }
    PRODUCTS {
        int id PK
        int category_id FK
        varchar name
        varchar slug UK
        text description
        varchar status "draft, published, archived"
        jsonb specifications "object; Sprint 3 validation"
        timestamptz created_at
        timestamptz updated_at
    }
    VARIANTS {
        int id PK
        int product_id FK
        jsonb option_values "e.g. color black, size m"
        timestamptz created_at
    }
    SKUS {
        int id PK
        int product_id FK
        int variant_id FK "nullable for simple products"
        varchar code UK
        numeric price "numeric 12,2"
        int stock_quantity "CHECK >= 0"
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }
    ASSETS {
        int id PK
        int product_id FK
        int variant_id FK "nullable"
        text storage_key
        varchar role
        varchar alt_text
        int sort_order
        timestamptz created_at
    }
    USERS {
        uuid id PK
        varchar role
    }
    CART_ITEMS {
        int id PK
        uuid user_id FK
        int sku_id FK "was variant_id in Sprint 1"
        int quantity
        timestamp added_at
    }
    ORDERS {
        int id PK
        uuid user_id FK
        varchar status
    }
    ORDER_ITEMS {
        int id PK
        int order_id FK
        int sku_id FK "was variant_id in Sprint 1"
        int quantity
        numeric unit_price "price snapshot"
    }
```

`USERS`, `CART_ITEMS`, `ORDERS`, `ORDER_ITEMS` are shown with their key columns only; their full definition stays as in Sprint 1. They are **not created or changed by the Sprint 2 migration**.

### Relationships, cardinality and delete/update policy

| Relationship | Cardinality | ON DELETE | ON UPDATE | Why |
|---|---|---|---|---|
| `categories.parent_id → categories.id` | 1 parent : 0..N children | RESTRICT | CASCADE | A category with children cannot be deleted; deactivate instead |
| `products.category_id → categories.id` | 1 category : 0..N products | RESTRICT | CASCADE | A category with products cannot be deleted |
| `variants.product_id → products.id` | 1 product : 0..N variants | CASCADE | CASCADE | A variant has no meaning without its product |
| `skus.product_id → products.id` | 1 product : 1..N SKUs (published products) | CASCADE | CASCADE | Same as above |
| `skus.(variant_id, product_id) → variants.(id, product_id)` | 1 variant : 0..N SKUs; `variant_id` NULL for simple products | CASCADE | CASCADE | Composite key guarantees the SKU's variant belongs to the **same** product |
| `assets.product_id → products.id` | 1 product : 0..N assets | CASCADE | CASCADE | Assets belong to the product |
| `assets.(variant_id, product_id) → variants` | 1 variant : 0..N assets (optional) | CASCADE | CASCADE | Same composite check |
| `cart_items.sku_id → skus.id` *(Sprint 3)* | 1 SKU : 0..N cart items | **RESTRICT** (planned) | CASCADE | A SKU in a cart/order can never be hard-deleted |
| `order_items.sku_id → skus.id` *(Sprint 3)* | 1 SKU : 0..N order items | **RESTRICT** (planned) | CASCADE | Order history must stay intact |

The CASCADE deletes above are safe because the planned `RESTRICT` from carts/orders to SKUs makes a delete of any sold product fail; such products are archived instead.

### Data dictionary

**categories**

| Column | Type | Rules |
|---|---|---|
| id | integer identity | PK |
| parent_id | integer | nullable FK; `<> id`; cycle-checked by trigger |
| name | varchar(100) | not null, not blank |
| slug | varchar(120) | not null, **unique** (`categories_slug_key`), `^[a-z0-9]+(-[a-z0-9]+)*$` |
| is_active | boolean | default true |
| created_at / updated_at | timestamptz | default now(); `updated_at` maintained by trigger |

**products**

| Column | Type | Rules |
|---|---|---|
| id | integer identity | PK |
| category_id | integer | not null FK (one canonical category) |
| name | varchar(200) | not null, not blank |
| slug | varchar(220) | not null, **unique** (`products_slug_key`), slug format |
| description | text | not null, default `''` |
| status | varchar(20) | `draft` (default) / `published` / `archived` |
| specifications | jsonb | not null, default `{}`, must be a JSON object |
| created_at / updated_at | timestamptz | as above |

**variants**

| Column | Type | Rules |
|---|---|---|
| id | integer identity | PK |
| product_id | integer | not null FK |
| option_values | jsonb | non-empty object, e.g. `{"color":"black","size":"m"}`; **unique per product** (`variants_product_options_key`) |
| created_at | timestamptz | default now() |

**skus**

| Column | Type | Rules |
|---|---|---|
| id | integer identity | PK |
| product_id | integer | not null FK |
| variant_id | integer | nullable; composite FK with `product_id` |
| code | varchar(64) | not null, **unique** (`skus_code_key`), upper-case `[A-Z0-9-]` |
| price | **numeric(12,2)** | not null, `>= 0` (exact decimal, no floating point) |
| stock_quantity | integer | not null, default 0, **`>= 0`** (`skus_stock_nonneg`) |
| is_active | boolean | default true |
| created_at / updated_at | timestamptz | as above |

**assets** *(schema only)*: `id`, `product_id`, `variant_id` (nullable), `storage_key`, `role` (`primary`/`gallery`/`swatch`), `alt_text`, `sort_order >= 0`, `created_at`.

**Specification rule (Sprint 3 will build on it).** Specifications are stored as validated JSONB on `products.specifications`, not as EAV tables. Rule: the value must be a flat JSON object; keys are `snake_case` (max 50 characters); values are strings, numbers or booleans; maximum 30 keys. The database already enforces "must be a JSON object"; the key/value rule is enforced in the admin form validation delivered in Sprint 3. Sprint 2 endpoints do not accept this field.

---

## 4. Administration routes

All routes are under `/api/v1/admin` and require `Authorization: Bearer <access token>` of a user whose `users.role = 'admin'`. Bodies and responses are JSON. Unknown body fields are rejected.

| Method | Route | Purpose | Success |
|---|---|---|---|
| POST | `/api/v1/admin/categories` | Create a category | 201 |
| GET | `/api/v1/admin/categories` | Category tree (children nested) | 200 |
| PATCH | `/api/v1/admin/categories/:id` | Update, deactivate (also deactivates children) or reactivate | 200 |
| DELETE | `/api/v1/admin/categories/:id` | Delete (only if no children and no products) | 204 |
| POST | `/api/v1/admin/products` | Create a **draft** product | 201 |
| GET | `/api/v1/admin/products` | Admin product records with category, variants, SKUs | 200 |
| PATCH | `/api/v1/admin/products/:id` | Update content, category or status | 200 |
| DELETE | `/api/v1/admin/products/:id` | Delete product with its variants/SKUs | 204 |
| POST | `/api/v1/admin/products/:id/skus` | Add a validated SKU (creates its variant when `option_values` is given) | 201 |
| PATCH | `/api/v1/admin/skus/:id` | Update price, stock or active status | 200 |
| DELETE | `/api/v1/admin/skus/:id` | Delete a SKU | 204 |

### Request fields

| Route | Body / query fields | Notes |
|---|---|---|
| POST categories | `name` (req), `slug` (req), `parent_id` (opt, int or null), `is_active` (opt) | |
| PATCH categories/:id | any of the above, at least one | `parent_id` change is cycle-checked |
| POST products | `name` (req), `slug` (req), `category_id` (req), `description` (opt) | `status` is **not** accepted: always `draft` |
| PATCH products/:id | any of `name`, `slug`, `description`, `category_id`, `status` | `status: "published"` needs an active SKU |
| GET products | query: `status`, `category_id`, `limit` (1–100, default 50), `offset` | |
| POST products/:id/skus | `code` (req), `price` (req, number, max 2 decimals, `>= 0`), `stock_quantity` (opt, int `>= 0`, default 0), `is_active` (opt, default true), `option_values` (opt, 1–5 options) | `code` is upper-cased, option names/values lower-cased |
| PATCH skus/:id | any of `price`, `stock_quantity`, `is_active` | stock is set as an absolute value |

### Response shape

Success: `{ "data": <object | array> }` (`GET products` adds `"meta": {"total","limit","offset"}`; DELETE returns no body).
SKU objects include a derived `"availability"`: `in_stock`, `out_of_stock` or `inactive`.

Error (same shape everywhere, never a server traceback):

```json
{ "error": { "code": "DUPLICATE_SKU_CODE", "message": "A SKU with this code already exists.", "details": [] } }
```

| Status | `error.code` | When |
|---|---|---|
| 400 | `INVALID_JSON` | Body is not valid JSON |
| 401 | `UNAUTHENTICATED` / `INVALID_TOKEN` | No bearer token / invalid or expired token |
| 403 | `FORBIDDEN` | Signed in but not an administrator |
| 404 | `NOT_FOUND` | Unknown id (or non-numeric id) |
| 409 | `DUPLICATE_PRODUCT_SLUG`, `DUPLICATE_CATEGORY_SLUG`, `DUPLICATE_SKU_CODE`, `DUPLICATE_VARIANT` | Uniqueness violated |
| 409 | `PUBLISH_REQUIRES_ACTIVE_SKU`, `LAST_ACTIVE_SKU`, `IN_USE` | Publish/availability rule, or record still referenced |
| 422 | `VALIDATION_ERROR` | Field validation failed; `details` = `[{ "field", "message" }]` |
| 422 | `CATEGORY_CYCLE`, `PARENT_INACTIVE`, `NEGATIVE_STOCK`, `NEGATIVE_PRICE`, `INVALID_REFERENCE` | Business/integrity rule |

Request/response examples for the endpoints are in §6.

---

## 5. Data integrity and authorization decisions

### Where each rule is enforced

| Rule | Database (cannot be bypassed) | API (clear message) |
|---|---|---|
| Unique category/product slug, SKU code | `UNIQUE` constraints | 409 `DUPLICATE_*` |
| One variant per option combination per product | `UNIQUE (product_id, option_values)` | 409 `DUPLICATE_VARIANT` |
| Valid combinations only | A combination exists only if a `variants` row exists; no placeholder SKU is ever created | Add-SKU endpoint creates only the requested combination |
| SKU's variant belongs to same product | Composite FK `(variant_id, product_id)` | 422 |
| Money is exact | `numeric(12,2)`, `CHECK price >= 0` | number with max 2 decimals |
| No negative stock | `CHECK stock_quantity >= 0` | 422; stock is set as an absolute value, not decremented blindly |
| No category cycles | `CHECK parent_id <> id` + trigger walking the descendants | 422 `CATEGORY_CYCLE` |
| Required fields, slug/code format | `NOT NULL`, `CHECK` regex | 422 `VALIDATION_ERROR` |
| Foreign keys | Explicit policies (§3) | 422 / 409 |

### Authorization

* **Authentication:** Supabase Auth access token (JWT) in the `Authorization` header, verified server-side with `auth.getUser(token)`. Missing/invalid token → **401**.
* **Authorization:** the caller's `users.role` (Sprint 1) must be `admin`, otherwise **403**. The check runs before any validation or data access (proved by the authorization tests, which assert no database call is made).
* **Database level:** RLS is enabled on all five catalog tables with **no** policy, so `anon`/`authenticated` clients cannot read or write them directly. Only the admin API, using the service-role key kept in a server-side environment variable, touches them. Public read policies are a Sprint 3 task.

### Business rules (answers with implementation examples)

**1. Can a draft product have no SKU? Can a published product have no sellable SKU?**
A draft may have no SKU: seed product `linen-coord-set` is a draft with 0 SKUs. A published product must have at least one **active** SKU. A trigger rejects `status = 'published'` without one (409 `PUBLISH_REQUIRES_ACTIVE_SKU`) and also rejects deactivating or deleting the last active SKU of a published product (409 `LAST_ACTIVE_SKU`). Tests: *cannot publish a product that has no active SKU*, *a published product cannot lose its last active SKU*.

**2. One canonical category, many, or both?**
One canonical category: `products.category_id` is `NOT NULL`. This matches the Sprint 1 cardinality (a category groups many products; a product sits under one category), keeps breadcrumbs and URLs unambiguous, and avoids a many-to-many table. Cross-listing (e.g. "Eid edit") can be added later as tags/collections without changing this column.

**3. What happens when a parent category is deactivated?**
The whole subtree is deactivated by a trigger: deactivating `western-wear` also deactivates `tops` and `dresses`, while `ethnic-wear` is unaffected. Products are not modified (they are hidden through their inactive category in public reads, Sprint 3). Reactivating a parent does **not** auto-reactivate children, and an active category cannot be created or moved under an inactive parent (422 `PARENT_INACTIVE`). Test: *deactivating a parent deactivates all its descendants*.

**4. How is an out-of-stock SKU represented in a public response?**
It is still returned, never hidden, with `is_active: true`, `stock_quantity: 0` and `"availability": "out_of_stock"`, so the storefront can show the size greyed out. Seed SKU `TEE-BLK-L` demonstrates this. Inactive SKUs report `"availability": "inactive"`.

**5. Can two SKUs share a price? Can a SKU have a price override?**
Yes, SKUs may share a price (`TEE-BLK-S`, `TEE-BLK-M`, `TEE-BLK-L` are all 1499.00). There is no product-level price, so every SKU carries its own price and an "override" is simply `PATCH /skus/:id { "price": ... }`. The previous `base_price` was removed to avoid two sources of truth. Orders keep `unit_price` snapshots (Sprint 1) so price changes never alter past orders.

**6. What prevents negative stock and duplicate SKU codes?**
`CHECK (stock_quantity >= 0)` and `UNIQUE (code)` in the database; the API validates first and maps violations to 422 `NEGATIVE_STOCK` and 409 `DUPLICATE_SKU_CODE`. Codes are normalised to upper case so `tee-blk-m` and `TEE-BLK-M` collide. The add-SKU operation is one database function (one transaction), so a duplicate code never leaves an orphan variant behind. Tests: *rejects negative stock on insert and on update*, *rejects duplicate SKU code and leaves no orphan variant behind*.

**7. What happens to a product referenced by a future cart or order after it is deactivated?**
Nothing is deleted. Products are archived (`status = 'archived'`) and SKUs are deactivated (`is_active = false`); rows stay, so cart/order foreign keys remain valid. Hard deletes of referenced SKUs are blocked by the planned `RESTRICT` (Sprint 3) and return 409 `IN_USE`. Order lines keep their own `unit_price`; a cart line pointing to an inactive SKU is shown as unavailable and cannot be checked out.

---

## 6. Seed data and demonstration

### Reproduce on a clean database

```bash
supabase db reset        # applies supabase/migrations/20261201000000_sprint2_catalog.sql, then supabase/seed.sql
```

`seed.sql` is idempotent (`ON CONFLICT DO NOTHING`).

| Requirement | Seed content |
|---|---|
| Two-level category tree | Western Wear → Tops, Dresses · Ethnic Wear → Kurtas |
| ≥ 3 products | Oversized Graphic Tee, Floral Summer Dress, Embroidered Lawn Kurta (published) + Linen Co-ord Set (draft, no SKU) |
| ≥ 4 valid SKUs | 8 SKUs: `TEE-BLK-S/M/L`, `TEE-WHT-S/M`, `DRESS-FLR-S/M`, `KURTA-001` |
| Multi-variant product with an unavailable combination | The tee has 5 variants; **white / l does not exist** (no variant, no SKU) |
| Out-of-stock example | `TEE-BLK-L` (stock 0) |
| Simple product without variants | `KURTA-001` (`variant_id` is NULL) |

### Demonstration (administrator flow)

Run `ADMIN_TOKEN=<token> ./scripts/demo.sh`. Tokens are redacted below.

**1. Create category**

```http
POST /api/v1/admin/categories
Authorization: Bearer ***redacted***

{ "name": "Bottoms", "slug": "bottoms", "parent_id": 1 }
```
```http
201 Created
{ "data": { "id": 6, "parent_id": 1, "name": "Bottoms", "slug": "bottoms", "is_active": true,
            "created_at": "2026-12-01T09:00:00Z", "updated_at": "2026-12-01T09:00:00Z" } }
```

**2. Create product (always a draft)**

```http
POST /api/v1/admin/products

{ "name": "High-Rise Wide Jeans", "slug": "high-rise-wide-jeans", "description": "Relaxed wide-leg denim.", "category_id": 6 }
```
```http
201 Created
{ "data": { "id": 5, "category_id": 6, "name": "High-Rise Wide Jeans", "slug": "high-rise-wide-jeans",
            "description": "Relaxed wide-leg denim.", "status": "draft", "specifications": {},
            "created_at": "2026-12-01T09:00:05Z", "updated_at": "2026-12-01T09:00:05Z" } }
```

**3. Add variant + SKU (one call)**

```http
POST /api/v1/admin/products/5/skus

{ "code": "JEANS-BLU-28", "price": 3999, "stock_quantity": 10, "option_values": { "color": "blue", "size": "28" } }
```
```http
201 Created
{ "data": { "id": 9, "product_id": 5, "variant_id": 8, "code": "JEANS-BLU-28", "price": 3999,
            "stock_quantity": 10, "is_active": true, "availability": "in_stock",
            "option_values": { "color": "blue", "size": "28" },
            "created_at": "2026-12-01T09:00:09Z", "updated_at": "2026-12-01T09:00:09Z" } }
```

**4. Retrieve through the admin API**

```http
GET /api/v1/admin/products?category_id=6
```
```http
200 OK
{ "data": [ { "id": 5, "name": "High-Rise Wide Jeans", "slug": "high-rise-wide-jeans", "status": "draft",
              "category": { "id": 6, "name": "Bottoms", "slug": "bottoms", "is_active": true },
              "variants": [ { "id": 8, "product_id": 5, "option_values": { "color": "blue", "size": "28" } } ],
              "skus": [ { "id": 9, "variant_id": 8, "code": "JEANS-BLU-28", "price": 3999, "stock_quantity": 10,
                          "is_active": true, "availability": "in_stock" } ] } ],
  "meta": { "total": 1, "limit": 50, "offset": 0 } }
```

```http
GET /api/v1/admin/categories
```
```http
200 OK
{ "data": [ { "id": 1, "name": "Western Wear", "slug": "western-wear", "parent_id": null, "is_active": true,
              "children": [ { "id": 3, "name": "Tops", "children": [] },
                            { "id": 4, "name": "Dresses", "children": [] },
                            { "id": 6, "name": "Bottoms", "children": [] } ] },
            { "id": 2, "name": "Ethnic Wear", "slug": "ethnic-wear", "parent_id": null, "is_active": true,
              "children": [ { "id": 5, "name": "Kurtas", "children": [] } ] } ] }
```
*(some category fields are omitted in this printout for space; the API returns all columns)*

**5. Other endpoints**

```http
PATCH /api/v1/admin/skus/9            { "stock_quantity": 0 }      -> 200 { "data": { ..., "stock_quantity": 0, "availability": "out_of_stock" } }
PATCH /api/v1/admin/products/5        { "status": "published" }    -> 200 { "data": { ..., "status": "published" } }
PATCH /api/v1/admin/categories/6      { "is_active": false }       -> 200 { "data": { ..., "is_active": false } }
DELETE /api/v1/admin/skus/9                                         -> 204 (409 LAST_ACTIVE_SKU if it is the last active SKU of a published product)
```

**6. Rejection paths**

```http
POST /api/v1/admin/products/5/skus  { "code": "JEANS-BLU-28", "price": 3999 }
409 { "error": { "code": "DUPLICATE_SKU_CODE", "message": "A SKU with this code already exists." } }

POST /api/v1/admin/products  { "name": "Dup", "slug": "high-rise-wide-jeans", "category_id": 6 }
409 { "error": { "code": "DUPLICATE_PRODUCT_SLUG", "message": "A product with this slug already exists." } }

PATCH /api/v1/admin/skus/9  { "stock_quantity": -1 }
422 { "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed.",
                 "details": [ { "field": "stock_quantity", "message": "Stock cannot be negative" } ] } }

POST /api/v1/admin/categories  { "name": "X", "slug": "x" }      (no Authorization header)
401 { "error": { "code": "UNAUTHENTICATED", "message": "A bearer token is required." } }
```

---

## 7. Test strategy, command and result

**Command:** `npm test` (runs `vitest run`; the database tests need `supabase start` running, or `TEST_DATABASE_URL` pointing at any PostgreSQL).

| Test file | Type | What it proves |
|---|---|---|
| `tests/db.catalog.test.ts` (30) | Model / integrity on a **real PostgreSQL** | Runs the real migration and seed in a throw-away schema: required fields, duplicate slug/SKU code, variant/SKU combination rules (unavailable combination absent, no cross-product variant), category self-parent and cycle prevention, subtree deactivation, negative stock/price, exact `numeric` price, publish rules, FK restrict |
| `tests/validation.test.ts` (14) | Validation | Request schemas (required fields, slug/code format, price decimals, negative/fractional stock, strict bodies), availability helper, category tree builder, database-error → clear client error mapping (no traceback) |
| `tests/admin.auth.test.ts` (47) | Authorization | All 11 admin endpoints return **401** with no/invalid token and **403** for non-admin users, with no data access; admin reaches the data layer; invalid JSON → 400; validation → 422 |

Every major business rule has at least one failure-path test.

**Result** (run on PostgreSQL 16):

```
 ✓ tests/db.catalog.test.ts (30 tests)
 ✓ tests/admin.auth.test.ts (47 tests)
 ✓ tests/validation.test.ts (14 tests)

 Test Files  3 passed (3)
      Tests  91 passed (91)
```

---

## 8. Known limitations and Sprint 3 backlog

**Known limitations**

* No public (shopper) catalog reads yet; RLS blocks direct client access to catalog tables.
* `assets` and `products.specifications` exist in the schema, but there are no endpoints for them.
* Authorization tests mock Supabase Auth; the integrity tests use a real database. There is no end-to-end HTTP test against a running Supabase stack.
* Stock is set as an absolute value; an atomic "decrement at checkout" operation is not built yet.
* One variant may technically have several SKUs (cardinality 1:N as required); the admin UI should normally create one.
* Option values are stored lower-cased; display formatting is a front-end concern.
* Prices use a single store currency; there is no `currency` column.
* Admin users are assigned by setting `users.role` directly in the database.

**Sprint 3 backlog (builds on these tables and SKU identities)**

1. Dynamic specifications: validation rule from §3 and admin form.
2. Assets: Supabase Storage upload, `assets` endpoints, ordering and alt text.
3. Public catalog reads and RLS read policies (active categories, published products, `availability`).
4. Publication rules beyond the single "needs an active SKU" check.
5. Catalog-to-cart readiness: `cart_items.sku_id` and `order_items.sku_id` referencing `skus.id` with `ON DELETE RESTRICT`, price snapshot at order time, atomic stock decrement.
6. Search, filters (size, colour, price) and pagination for the storefront.
