// Authorization tests (CAT06): every admin route rejects unauthenticated and non-admin callers
// BEFORE touching any data. Supabase is mocked so these tests need no network.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: null as null | { id: string },
  role: null as null | string,
  tableCalls: 0,
  rpcCalls: 0,
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) =>
        token === 'bad' || !state.user
          ? { data: { user: null }, error: { message: 'invalid' } }
          : { data: { user: state.user }, error: null },
    },
    from: (table: string) => {
      if (table !== 'users') state.tableCalls++;
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: state.role ? { role: state.role } : null, error: null }),
        single: async () => ({ data: { id: 1, is_active: true, stock_quantity: 1 }, error: null }),
        insert: () => chain,
        update: () => chain,
        delete: () => chain,
        order: () => chain,
        range: () => chain,
        then: (res: any) => res({ data: [], error: null, count: 0 }),
      };
      return chain;
    },
    rpc: () => {
      state.rpcCalls++;
      return { single: async () => ({ data: { id: 1, is_active: true, stock_quantity: 1 }, error: null }) };
    },
  }),
}));

import * as categories from '../app/api/v1/admin/categories/route';
import * as categoryById from '../app/api/v1/admin/categories/[id]/route';
import * as products from '../app/api/v1/admin/products/route';
import * as productById from '../app/api/v1/admin/products/[id]/route';
import * as productSkus from '../app/api/v1/admin/products/[id]/skus/route';
import * as skuById from '../app/api/v1/admin/skus/[id]/route';

const params = { params: Promise.resolve({ id: '1' }) };
const BODY = JSON.stringify({ name: 'X', slug: 'x', category_id: 1, code: 'A-1', price: 10, stock_quantity: 1, is_active: true });

// [label, handler, method, usesParams]
const routes: Array<[string, (r: Request, c?: any) => Promise<Response>, string]> = [
  ['POST   /categories', categories.POST, 'POST'],
  ['GET    /categories', categories.GET, 'GET'],
  ['PATCH  /categories/:id', categoryById.PATCH as any, 'PATCH'],
  ['DELETE /categories/:id', categoryById.DELETE as any, 'DELETE'],
  ['POST   /products', products.POST, 'POST'],
  ['GET    /products', products.GET, 'GET'],
  ['PATCH  /products/:id', productById.PATCH as any, 'PATCH'],
  ['DELETE /products/:id', productById.DELETE as any, 'DELETE'],
  ['POST   /products/:id/skus', productSkus.POST as any, 'POST'],
  ['PATCH  /skus/:id', skuById.PATCH as any, 'PATCH'],
  ['DELETE /skus/:id', skuById.DELETE as any, 'DELETE'],
];

const call = (handler: (r: Request, c?: any) => Promise<Response>, method: string, token?: string) =>
  handler(
    new Request('http://localhost/api/v1/admin/x', {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: method === 'GET' || method === 'DELETE' ? undefined : BODY,
    }),
    params,
  );

beforeEach(() => {
  Object.assign(state, { user: null, role: null, tableCalls: 0, rpcCalls: 0 });
});

describe.each(routes)('%s', (_label, handler, method) => {
  it('401 without a token', async () => {
    const res = await call(handler, method);
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('UNAUTHENTICATED');
    expect(state.tableCalls + state.rpcCalls).toBe(0);
  });

  it('401 with an invalid token', async () => {
    const res = await call(handler, method, 'bad');
    expect(res.status).toBe(401);
    expect(state.tableCalls + state.rpcCalls).toBe(0);
  });

  it('403 for a signed-in non-admin (customer)', async () => {
    state.user = { id: 'u1' };
    state.role = 'customer';
    const res = await call(handler, method, 'good');
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('FORBIDDEN');
    expect(state.tableCalls + state.rpcCalls).toBe(0);
  });

  it('403 for a signed-in user with no profile row', async () => {
    state.user = { id: 'u2' };
    state.role = null;
    expect((await call(handler, method, 'good')).status).toBe(403);
  });
});

describe('admin is allowed through', () => {
  it('admin passes authorization and reaches the data layer', async () => {
    state.user = { id: 'admin1' };
    state.role = 'admin';
    const res = await call(categories.GET, 'GET', 'good');
    expect(res.status).toBe(200);
    expect(state.tableCalls).toBeGreaterThan(0);
  });

  it('invalid JSON from an admin is a 400, not a 500', async () => {
    state.user = { id: 'admin1' };
    state.role = 'admin';
    const res = await categories.POST(
      new Request('http://localhost/x', { method: 'POST', headers: { authorization: 'Bearer good' }, body: '{not json' }),
    );
    expect(res.status).toBe(400);
  });

  it('validation failure from an admin is a 422 with field details', async () => {
    state.user = { id: 'admin1' };
    state.role = 'admin';
    const res = await productSkus.POST(
      new Request('http://localhost/x', {
        method: 'POST',
        headers: { authorization: 'Bearer good' },
        body: JSON.stringify({ code: 'A-1', price: -5, stock_quantity: -1 }),
      }),
      params,
    );
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details.map((d: any) => d.field).sort()).toEqual(['price', 'stock_quantity']);
    expect(state.rpcCalls).toBe(0);
  });
});
