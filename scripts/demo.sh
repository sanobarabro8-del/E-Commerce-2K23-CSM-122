#!/usr/bin/env bash
# Sprint 2 demonstration: admin creates a category, product, variant+SKU, then reads everything back.
# Usage: ADMIN_TOKEN=<admin access token> BASE_URL=http://localhost:3000 ./scripts/demo.sh
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:3000}"
: "${ADMIN_TOKEN:?Set ADMIN_TOKEN to an admin user's access token}"
api() { curl -sS -w '\nHTTP %{http_code}\n' -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' "$@"; }

echo "# 1. create category (under Western Wear, id 1)"
api -X POST "$BASE_URL/api/v1/admin/categories" -d '{"name":"Bottoms","slug":"bottoms","parent_id":1}'

echo "# 2. create draft product (category id from step 1)"
api -X POST "$BASE_URL/api/v1/admin/products" -d '{"name":"High-Rise Wide Jeans","slug":"high-rise-wide-jeans","description":"Relaxed wide-leg denim.","category_id":6}'

echo "# 3. add SKU = variant (blue / 28) + SKU in one call"
api -X POST "$BASE_URL/api/v1/admin/products/5/skus" -d '{"code":"JEANS-BLU-28","price":3999,"stock_quantity":10,"option_values":{"color":"blue","size":"28"}}'

echo "# 4. retrieve records through the admin API"
api "$BASE_URL/api/v1/admin/products?category_id=6"
api "$BASE_URL/api/v1/admin/categories"

echo "# 5. rejection paths"
api -X POST "$BASE_URL/api/v1/admin/products/5/skus" -d '{"code":"JEANS-BLU-28","price":3999}'                 # 409 duplicate SKU
api -X POST "$BASE_URL/api/v1/admin/products" -d '{"name":"Dup","slug":"high-rise-wide-jeans","category_id":6}'  # 409 duplicate slug
api -X PATCH "$BASE_URL/api/v1/admin/skus/9" -d '{"stock_quantity":-1}'                                         # 422 negative stock
curl -sS -w '\nHTTP %{http_code}\n' -X POST "$BASE_URL/api/v1/admin/categories" -H 'Content-Type: application/json' -d '{"name":"X","slug":"x"}'  # 401
