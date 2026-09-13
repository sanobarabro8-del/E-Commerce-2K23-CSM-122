# E-Commerce SDLC Assignment — Sprint 1: Architecture & Scope Definition

**Project:** Girls' Fashion Clothing E-Commerce Platform
**Course:** E-Commerce
**Sprint:** 1 — System Architecture & Scope Definition
**Document Path:** `/docs/SPRINT_1.md`

---

## Section 1: Target Audience & Market Focus

**Domain Scope:** Apparel (Retail) — women's/girls' clothing: casual wear, western tops, dresses, and everyday ethnic wear. No menswear or kidswear in scope; the catalog is focused entirely on girls/young-women's fashion.

**Core Pain Point:** Buying clothes online is risky when you can't try them on — sizing varies brand to brand, colors look different on camera, and returns are a hassle for both the buyer and the seller. The platform needs to make size and fit information clear upfront (proper size charts, multiple photos per color) so fewer orders end up returned or exchanged.

**Primary Personas:**

- **Areeba, 20, university student.** Buys clothes mostly for outings and get-togethers, browses Instagram and TikTok for style inspiration before landing on a store. Wants to quickly check if a size will actually fit her without messaging the seller to ask. Shops on her phone, almost never on a laptop.

- **Zainab, 26, working professional.** Buys smart-casual pieces for office and weekends. Doesn't have time to scroll endlessly — wants good filters (by size, color, occasion) so she can find something in a few minutes. Cares about how a piece actually looks once ordered, not just how it looks in one flattering photo.

- **Farah, 41, buying for her teenage daughter.** Not very familiar with the latest trends, so she relies on clear product descriptions and a simple checkout rather than browsing style feeds. Wants an easy way to track the order since it's often a gift or for a specific event date.

---

## Section 2: Minimum Viable Product (MVP) Feature Scope

The MVP has to solve the actual problem with buying clothes online — sizing confusion — while still covering the standard browse-to-checkout flow within the semester timeline.

**Table 1 — Feature Scope Matrix**

| Category | Feature Name | Description | Priority |
|---|---|---|---|
| Authentication | User Sign Up & Login | Email/password and Google login via Supabase Auth, with a saved profile and shipping address. | High (MVP) |
| Catalog | Product Browsing & Search | Browse by category (tops, dresses, ethnic wear) with filters for size, color, and price; each product page includes a size chart and photos for every available color. | High (MVP) |
| Variants | Size & Color Selection | Each product has multiple size/color combinations, each tracked separately for stock — so a shopper can't order a size that's actually sold out. | High (MVP) |
| Wishlist | Save for Later | Bookmarking for items a shopper wants to think over before buying, common behavior for clothing since people compare across a few options first. | Medium |
| Cart | Cart Management | Add, update, and remove items, with the selected size/color locked into the cart line so it doesn't change after the fact. | High (MVP) |
| Checkout | Order Placement & Payment | Stripe-based checkout (test mode) that captures shipping details and generates the order once payment clears. | High (MVP) |
| Orders | Order Tracking | Shoppers can view past orders and current status: Pending, Processing, Shipped, Delivered. | Medium |
| Admin | Inventory Management | Store owner can add products, manage size/color variants, and update stock per variant from a simple back-office screen. | High (MVP) |
| Media | Product Photo Uploads | Photos per product and per color variant, stored via Supabase Storage — critical for clothing since color accuracy is a common return reason. | Medium |

**Not in MVP scope:** virtual try-on, size recommendation quizzes, and loyalty points. Realistic to add later once there's real order and return data to work from.

---

## Section 3: Tech Stack Selection & Justification

- **Frontend Framework:** Next.js (React)
  *Justification:* Clothing pages depend on multiple product images per variant loading fast, and Next.js's built-in image optimization keeps that from slowing the site down. Server-side rendering also means product pages are indexable by search engines, which matters for a store trying to get discovered without a big ad budget.

- **Backend Infrastructure:** Supabase (BaaS)
  *Justification:* Building custom auth and API endpoints from zero isn't realistic for a one-semester build. Supabase provides a full PostgreSQL database with auto-generated APIs, so the team gets a real backend without maintaining separate servers.

- **Database Management System:** PostgreSQL (via Supabase)
  *Justification:* Clothing adds a variant layer on top of the usual product model — a single product can have several size/color combinations, each with its own stock count. That's a relational structure by nature, and PostgreSQL enforces the constraints (a cart item can't reference a variant that doesn't exist) that a document database would leave to the application to check manually.

- **Authentication:** Supabase Auth
  *Justification:* Provides session/token handling out of the box and integrates with PostgreSQL Row Level Security, so a shopper's cart, wishlist, and order history stay private to their account at the database level.

- **File Storage:** Supabase Storage
  *Justification:* Every product needs several photos per color variant, so storage needs to scale with the catalog. Keeping it in the same Supabase project as the database and auth avoids managing a separate image hosting service.

- **Payments:** Stripe (test mode)
  *Justification:* PCI-compliant checkout that connects to Next.js API routes for webhook-based order confirmation, keeping card data off the app's own servers entirely.

**Why this stack fits the project:** it handles the extra complexity clothing brings — sizes, colors, per-variant stock — without needing a heavier custom backend, and it's a stack that could keep running past the course if the store were to actually launch.

---

## Section 4: Entity-Relationship Diagram (ERD)

**Entities covered:** Users, Products, Product_Variants, Categories, Orders, Order_Items, Cart_Items.

**Cardinality:**
- A user can place many orders, and can hold many items in their cart (1:N each).
- A product has many variants (size/color combinations); each variant belongs to exactly one product (1:N).
- An order contains many order items, and each order item belongs to one order (1:N).
- Each order item and cart item points to one specific product variant, not just the base product — since stock and price can differ by size/color.
- A category groups many products; each product sits under one category (1:N).

```mermaid
erDiagram
    USERS ||--o{ ORDERS : places
    USERS ||--o{ CART_ITEMS : owns
    ORDERS ||--|{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ PRODUCT_VARIANTS : has
    PRODUCT_VARIANTS ||--o{ ORDER_ITEMS : ordered_in
    PRODUCT_VARIANTS ||--o{ CART_ITEMS : added_to
    CATEGORIES ||--o{ PRODUCTS : groups

    USERS {
        uuid id PK
        varchar email
        varchar password_hash
        varchar full_name
        varchar phone
        varchar role
        timestamp created_at
    }

    CATEGORIES {
        int id PK
        varchar name
        varchar slug
    }

    PRODUCTS {
        int id PK
        int category_id FK
        varchar name
        text description
        decimal base_price
        varchar image_url
        timestamp created_at
    }

    PRODUCT_VARIANTS {
        int id PK
        int product_id FK
        varchar size
        varchar color
        varchar sku
        decimal price
        int stock_quantity
        varchar variant_image_url
    }

    CART_ITEMS {
        int id PK
        uuid user_id FK
        int variant_id FK
        int quantity
        timestamp added_at
    }

    ORDERS {
        int id PK
        uuid user_id FK
        decimal total_amount
        varchar status
        varchar shipping_address
        varchar stripe_payment_id
        timestamp created_at
    }

    ORDER_ITEMS {
        int id PK
        int order_id FK
        int variant_id FK
        int quantity
        decimal unit_price
    }
```

**Keys & Constraints:**
- `USERS.id` is a UUID, matching Supabase Auth's native user ID, and is the FK target in `ORDERS` and `CART_ITEMS`.
- `PRODUCT_VARIANTS` is what actually gets added to cart/orders, not `PRODUCTS` directly — this is the key structural difference from a jewelry or single-SKU store, since size and color each need their own stock count and SKU.
- `ORDER_ITEMS.unit_price` locks the price at time of purchase, independent of later changes to `PRODUCT_VARIANTS.price` (e.g., a sale).
- `ORDERS.status` is restricted to: `pending`, `processing`, `shipped`, `delivered`, `cancelled`.
- Row Level Security on `CART_ITEMS` and `ORDERS` ensures each user only ever sees their own data, enforced by the database.

---

