import { z } from 'zod';

const slug = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single hyphens only');

const id = z.number().int().positive();
const nonEmpty = (o: object) => Object.keys(o).length > 0;
const atLeastOne = 'At least one field is required';

// Money: number with at most 2 decimals, stored as numeric(12,2) (never float in the DB).
const money = z
  .number()
  .min(0, 'Price cannot be negative')
  .max(9_999_999.99)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Price can have at most 2 decimal places');

const stock = z.number().int('Stock must be a whole number').min(0, 'Stock cannot be negative').max(1_000_000);

/** Option values are normalised to lowercase so "Black" and "black" are the same combination. */
export const optionValues = z
  .record(z.string(), z.string())
  .refine((o) => Object.keys(o).length >= 1 && Object.keys(o).length <= 5, 'Provide 1 to 5 options')
  .refine(
    (o) => Object.entries(o).every(([k, v]) => /^[A-Za-z][A-Za-z0-9_]{0,29}$/.test(k.trim()) && v.trim().length >= 1 && v.trim().length <= 50),
    'Option names must be letters/digits/underscore (max 30) and values 1-50 characters',
  )
  .transform((o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.trim().toLowerCase(), v.trim().toLowerCase()])));

export const categoryCreate = z
  .object({
    name: z.string().trim().min(1).max(100),
    slug: slug(120),
    parent_id: id.nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

export const categoryUpdate = categoryCreate.partial().strict().refine(nonEmpty, atLeastOne);

// A product is always created as a draft (status is not accepted on create).
export const productCreate = z
  .object({
    name: z.string().trim().min(1).max(200),
    slug: slug(220),
    description: z.string().max(5000).optional(),
    category_id: id,
  })
  .strict();

export const productUpdate = z
  .object({
    name: z.string().trim().min(1).max(200),
    slug: slug(220),
    description: z.string().max(5000),
    category_id: id,
    status: z.enum(['draft', 'published', 'archived']),
  })
  .partial()
  .strict()
  .refine(nonEmpty, atLeastOne);

export const skuCreate = z
  .object({
    code: z
      .string()
      .trim()
      .transform((s) => s.toUpperCase())
      .pipe(z.string().min(1).max(64).regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/, 'Use letters, digits and single hyphens only')),
    price: money,
    stock_quantity: stock.default(0),
    is_active: z.boolean().default(true),
    option_values: optionValues.optional(), // omit for a simple product without options
  })
  .strict();

export const skuUpdate = z
  .object({ price: money, stock_quantity: stock, is_active: z.boolean() })
  .partial()
  .strict()
  .refine(nonEmpty, atLeastOne);

export const productListQuery = z.object({
  status: z.enum(['draft', 'published', 'archived']).optional(),
  category_id: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
