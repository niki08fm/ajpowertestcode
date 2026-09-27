import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { api, dmy, qty } from '../api';

/**
 * The delivery challan the driver carries, as a PDF: who sent it, where
 * it is going, how it travels, what is on the lorry, and three places to
 * sign. No rates or values. Spec §6.
 */
export async function downloadChallanPdf(dcId) {
  const dc = await api.get(`/challans/${dcId}`);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = 14;
  const ink = () => pdf.setTextColor(20);
  const muted = () => pdf.setTextColor(110);

  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); ink();
  pdf.text('AJ Power Solutions', M, 18);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); muted();
  pdf.text(`${dc.branch_name || ''} branch`, M, 23);
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13); ink();
  pdf.text('DELIVERY CHALLAN', W - M, 18, { align: 'right' });
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10);
  pdf.text(`${dc.doc_no}   ${dmy(dc.dc_date)}`, W - M, 23, { align: 'right' });
  pdf.setDrawColor(40); pdf.line(M, 27, W - M, 27);

  const col = (W - 2 * M) / 3;
  const block = (x, title, rows) => {
    let y = 34;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8); muted();
    pdf.text(title.toUpperCase(), x, y);
    y += 5;
    for (const [label, value] of rows) {
      if (!value) continue;
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); muted();
      pdf.text(label, x, y);
      pdf.setFontSize(9.5); ink();
      const wrapped = pdf.splitTextToSize(String(value), col - 26);
      pdf.text(wrapped, x + 24, y);
      y += 5 * wrapped.length;
    }
    return y;
  };
  const y1 = block(M, 'From', [['Store', dc.from_name], ['Location', dc.from_location]]);
  const y2 = block(M + col, 'To', [
    ['Site', `${dc.to_name}${dc.to_code ? ` (${dc.to_code})` : ''}`], ['Location', dc.to_location],
    ['Site head', dc.head_name], ['Store keeper', dc.keeper_name]]);
  const y3 = block(M + 2 * col, 'Transport', [
    ['Mode', dc.transport_mode === 'HIRED' ? 'Hired' : dc.transport_mode === 'OWN' ? 'Own vehicle' : ''],
    ['Transporter', dc.transporter], ['Vehicle', dc.vehicle_no], ['Driver', dc.driver],
    ['Phone', dc.driver_phone], ['LR / e-way', dc.lr_no]]);

  autoTable(pdf, {
    startY: Math.max(y1, y2, y3) + 4,
    head: [['Sl', 'Item code', 'Description', 'Make', 'Unit', 'Qty', 'For PRN']],
    body: dc.lines.map((l, i) => [i + 1, l.item_code, l.item_name, l.make_name || '', l.uom,
      qty(l.sent_qty), (l.against || '').replace(/: [\d.,]+/g, '')]),
    styles: { fontSize: 9, cellPadding: 2 },
    headStyles: { fillColor: [31, 42, 58] },
    columnStyles: { 0: { cellWidth: 9 }, 5: { halign: 'right' } },
    margin: { left: M, right: M },
  });

  let y = pdf.lastAutoTable.finalY + 6;
  pdf.setFontSize(9); ink();
  pdf.text(`${dc.lines.length} line${dc.lines.length === 1 ? '' : 's'}`, M, y);
  if (dc.note) { y += 5; pdf.text(pdf.splitTextToSize(`Note: ${dc.note}`, W - 2 * M), M, y); }

  let sy = Math.max(y + 24, H - 40);
  if (sy > H - 20) { pdf.addPage(); sy = 40; }
  const sw = (W - 2 * M - 16) / 3;
  ['Store in-charge', 'Driver', 'Received at site (name, date)'].forEach((t, i) => {
    const x = M + i * (sw + 8);
    pdf.line(x, sy, x + sw, sy);
    pdf.setFontSize(8); muted(); pdf.text(t, x, sy + 4); ink();
  });
  pdf.save(`${dc.doc_no.replace(/\//g, '-')}.pdf`);
}
