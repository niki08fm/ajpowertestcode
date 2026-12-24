/** Compare typed preparation with the saved sheet before submitting. */
export function lineNeedsSaving(line, edit) {
  if (!edit) return false;
  // a line not started yet has nothing to save, whatever its estimate box shows
  if (!line.items.length && !edit.items.some((r) => r.item)) return false;
  if (Number(edit.estQty || 0) !== Number(line.est_qty || 0)) return true;
  const rows = edit.items;
  if (rows.length !== line.items.length) return true;
  return rows.some((row, i) => {
    const saved = line.items[i];
    return !row.item || Number(row.item.id) !== Number(saved.item_id)
      || (row.makes || []).join(',') !== (saved.makes || []).map((m) => m.id).join(',')
      || Number(row.itemQty) !== Number(saved.item_qty)
      || !!row.estManual !== !!saved.est_manual
      || (row.estManual && Number(row.est || 0) !== Number(saved.est_qty));
  });
}

/**
 * What the server is sent for one line, or why it cannot be sent yet.
 * Blank rows (no item picked) are left out; an RA line needs no estimate.
 */
export function linePayload(line, edit) {
  if (!edit) return { missing: null };
  const items = edit.items.filter((r) => r.item && Number(r.itemQty) > 0);
  if (!items.length) return { missing: `Line ${line.sno} needs an item` };
  const ra = Number(line.qty) === 0;
  if (!ra && !(Number(edit.estQty) > 0)) return { missing: `Line ${line.sno} needs an estimated quantity` };
  return {
    body: {
      estQty: Number(edit.estQty) || 0,
      items: items.map((r) => ({
        itemId: r.item.id,
        makeIds: (r.makes || []).map(Number),
        itemQty: Number(r.itemQty),
        ...(r.estManual ? { estQty: Number(r.est) || 0 } : {}),
      })),
    },
  };
}
