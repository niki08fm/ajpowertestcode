const round = (n) => Math.round(Number(n) * 1000) / 1000;

export function groupStoreDemand(data) {
  const groups = new Map();
  for (const row of data.rows || []) {
    const key = `${row.branch_id}:${row.item_id}`;
    if (!groups.has(key)) groups.set(key, { key, itemId: row.item_id, name: row.item_name,
      code: row.item_code, uom: row.uom, need: 0, rows: [],
      stock: data.stock?.[row.branch_id]?.items?.[row.item_id] || { shelf: 0, held: 0, free: 0, refills: [] } });
    const group = groups.get(key);
    group.need = round(group.need + Number(row.to_decide_qty));
    group.rows.push(row);
  }
  return [...groups.values()];
}

// The API sorts PRNs by needed date. Allocate shared stock once, in that order.
export function planStoreRequest(groups, values) {
  const lines = [];
  for (const group of groups) {
    const value = values[group.key] ?? '';
    const entered = value === '' ? 0 : Number(value);
    const max = Math.min(group.need, Number(group.stock.free));
    if (!Number.isFinite(entered) || entered < 0 || entered > max + 0.0005) {
      return { lines: [], error: `${group.name}: enter a quantity between 0 and ${round(max)}.` };
    }
    let left = round(entered);
    for (const row of group.rows) {
      const take = round(Math.min(left, Number(row.to_decide_qty)));
      if (take > 0) lines.push({ indentId: row.indent_id, itemId: group.itemId, qty: take });
      left = round(left - take);
    }
  }
  if (lines.length > 300) return { lines: [], error: 'Select fewer PRNs for one store request.' };
  return { lines, error: null };
}
