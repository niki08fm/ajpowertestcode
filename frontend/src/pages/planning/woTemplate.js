/**
 * The blank work order sheet planning fills in from the client's copy.
 * The headers are the ones the importer matches on (backend/src/lib/woImport.js),
 * and a test reads this very sheet back through it, so the two cannot drift.
 */
export const WO_TEMPLATE_ROWS = [
  // keep these two rows free of the column words below, or the importer takes one of them for the header
  ['Fill one row per line from the client\'s signed copy, then drop this file on the New site page.'],
  ['Every line needs a quantity, or RA (rate only) where the client agreed no quantity, and at least one rate.'],
  [],
  ['S.No', 'Description', 'Unit', 'Qty', 'Supply Rate', 'Installation Rate'],
];

export async function downloadWoTemplate() {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet(WO_TEMPLATE_ROWS);
  ws['!cols'] = [{ wch: 6 }, { wch: 60 }, { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Work order');
  XLSX.writeFile(wb, 'work-order-template.xlsx');
}
