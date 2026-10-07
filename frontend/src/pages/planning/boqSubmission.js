/** Compare typed preparation with the saved sheet before submitting. */
export function lineNeedsSaving(line, edit) {
  if (!edit) return false;
  if (Number(edit.estQty || 0) !== Number(line.est_qty || 0)) return true;
  const rows = edit.items;
  if (rows.length !== line.items.length) return true;
  return rows.some((row, i) => {
    const saved = line.items[i];
    return !row.item || Number(row.item.id) !== Number(saved.item_id)
      || Number(row.makeId || 0) !== Number(saved.make_id || 0)
      || Number(row.itemQty) !== Number(saved.item_qty)
      || !!row.estManual !== !!saved.est_manual
      || (row.estManual && Number(row.est || 0) !== Number(saved.est_qty));
  });
}
