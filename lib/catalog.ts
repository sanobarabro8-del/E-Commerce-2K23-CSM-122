export type Availability = 'in_stock' | 'out_of_stock' | 'inactive';

/** Public/admin availability of a SKU. An out-of-stock SKU is still returned (not hidden). */
export function availability(sku: { is_active: boolean; stock_quantity: number }): Availability {
  if (!sku.is_active) return 'inactive';
  return sku.stock_quantity > 0 ? 'in_stock' : 'out_of_stock';
}

export function withAvailability<T extends { is_active: boolean; stock_quantity: number }>(sku: T) {
  return { ...sku, availability: availability(sku) };
}

export type TreeNode<T> = T & { children: TreeNode<T>[] };

/** Turns a flat list of categories into a nested tree (roots first, order preserved). */
export function buildTree<T extends { id: number; parent_id: number | null }>(rows: T[]): TreeNode<T>[] {
  const nodes = new Map<number, TreeNode<T>>();
  rows.forEach((r) => nodes.set(r.id, { ...r, children: [] }));
  const roots: TreeNode<T>[] = [];
  nodes.forEach((node) => {
    const parent = node.parent_id === null ? undefined : nodes.get(node.parent_id);
    if (parent) parent.children.push(node);
    else roots.push(node);
  });
  return roots;
}
