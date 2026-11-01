// A project at the size real ones run at: 100 work-order lines, each made
// of at least 5 BOQ items, every item with one to three approved makes in
// order of preference. Built from the item master, so every item and make
// is a real one. Seeded, so every run makes the same project.
// Screenshot and prototype data only (CI); never part of a migration.

const seed = (n) => () => { n |= 0; n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rnd = seed(2026);
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const one = (xs) => xs[Math.floor(rnd() * xs.length)];
const r3 = (x) => Math.round(x * 1000) / 1000;
const shuffle = (xs) => { const a = xs.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const TOWERS = ['Tower A', 'Tower B', 'Tower C', 'Tower D'];
const PLACES = ['basement B1', 'basement B2', 'the podium', 'the clubhouse', 'the STP room', 'the pump room', 'the DG yard', 'the main LT room', 'the lift machine room', 'the terrace'];
const where = () => (rnd() < 0.6 ? `${one(TOWERS)}, floors ${int(1, 10)} to ${int(11, 24)}` : one(PLACES));

/**
 * One kind of work-order line: what the client writes, its unit, how many
 * and at what rate, and the BOQ items that make one unit of it — the main
 * item first, then the accessories (category, how many per unit).
 */
const KINDS = [
  { cat: 'ARM', uom: 'm', qty: [60, 650], sup: [380, 1850], inst: [45, 160],
    say: (m) => `Supply, laying and termination of ${m} armoured cable from the main LT panel to ${where()}, on cable tray with clamps, including glands, lugs and testing`,
    per: [1.03], acc: [['CTM', 0.02], ['CTM', 0.04], ['CTM', 0.01], ['CDT', 0.05], ['WIR', 1.02], ['FLC', 0.01]] },
  { cat: 'FLC', uom: 'm', qty: [120, 900], sup: [45, 260], inst: [18, 60],
    say: (m) => `Supply and laying of ${m} for equipment feeders in ${where()}, in PVC conduit, with end terminations`,
    per: [1.05], acc: [['CDT', 1.02], ['CDT', 0.25], ['CTM', 0.04], ['CTM', 0.02], ['WIR', 1.02], ['SWS', 0.01]] },
  { cat: 'WIR', uom: 'nos', qty: [40, 320], sup: [780, 1550], inst: [280, 620],
    say: (m) => `Point wiring for light and fan points with ${m} in 20 mm PVC conduit, recessed, including switch, plate and box — ${where()}`,
    per: [12], acc: [['WIR', 12], ['FLW', 3], ['CDT', 8], ['CDT', 2], ['SWS', 1], ['SWS', 1]] },
  { cat: 'SWS', uom: 'nos', qty: [30, 260], sup: [650, 1450], inst: [220, 480],
    say: (m) => `Supply and fixing of ${m} socket outlet points, 6/16 A, with wiring from the DB — ${where()}`,
    per: [1], acc: [['SWS', 1], ['WIR', 14], ['WIR', 7], ['CDT', 9], ['CDT', 2], ['FLW', 2]] },
  { cat: 'DBM', uom: 'nos', qty: [2, 26], sup: [6200, 42000], inst: [650, 2600],
    say: (m) => `Supply, installation and testing of ${m}, wall mounted, with incomer and outgoing MCBs as per the SLD — ${where()}`,
    per: [1], acc: [['MCB', 8], ['MCB', 4], ['RCB', 2], ['RCC', 1], ['CTM', 12], ['CTM', 6]] },
  { cat: 'MCB', uom: 'nos', qty: [20, 180], sup: [380, 2400], inst: [80, 180],
    say: (m) => `Supply and fixing of ${m} in the existing distribution boards, with lugs and interconnection — ${where()}`,
    per: [1], acc: [['CTM', 2], ['CTM', 2], ['WIR', 1.5], ['FLW', 1], ['MCB', 0.1], ['DBM', 0.05]] },
  { cat: 'ISK', uom: 'nos', qty: [4, 40], sup: [2600, 9200], inst: [420, 1100],
    say: (m) => `Supply and installation of ${m} for equipment, with isolator and flexible cable — ${where()}`,
    per: [1], acc: [['ISO', 1], ['FLC', 6], ['CTM', 2], ['CTM', 2], ['CDT', 4], ['MCB', 1]] },
  { cat: 'ISO', uom: 'nos', qty: [4, 36], sup: [1800, 7400], inst: [380, 950],
    say: (m) => `Supply and fixing of ${m} for AC outdoor units and lifts, with cabling from the DB — ${where()}`,
    per: [1], acc: [['FLC', 8], ['CTM', 2], ['CTM', 4], ['CDT', 6], ['MCB', 1], ['WIR', 8]] },
  { cat: 'RCC', uom: 'nos', qty: [6, 60], sup: [2100, 6800], inst: [260, 640],
    say: (m) => `Supply and fixing of ${m} earth leakage protection in the flat DBs — ${where()}`,
    per: [1], acc: [['MCB', 2], ['CTM', 4], ['WIR', 2], ['FLW', 1.5], ['RCB', 0.5], ['DBM', 0.1]] },
];

/**
 * The 100 lines, ready to post as a work order, and for each line the BOQ
 * items with their makes. `byCat` is the item master grouped by category
 * code, holding only items that have at least one approved make.
 */
export function bigProject(allItems, n = 100) {
  const byCat = {};
  for (const it of allItems) {
    if (!it.makeList?.length || it.status !== 'ACTIVE') continue;
    (byCat[it.category.code] ||= []).push(it);
  }
  const kinds = KINDS.filter((k) => byCat[k.cat]?.length);
  const makesOf = (it) => shuffle(it.makeList).slice(0, int(1, Math.min(3, it.makeList.length))).map((m) => m.id);
  const lines = []; const boq = [];
  for (let i = 0; i < n; i++) {
    const k = kinds[i % kinds.length];
    const main = one(byCat[k.cat]);
    const qty = k.uom === 'm' ? Math.round(int(k.qty[0], k.qty[1]) / 5) * 5 : int(k.qty[0], k.qty[1]);
    lines.push({ description: k.say(main.name.toLowerCase()), uom: k.uom, qty, supplyRate: int(k.sup[0], k.sup[1]), instRate: int(k.inst[0], k.inst[1]) });
    // the main item, then 4 to 6 accessories, no item twice on a line
    const used = new Set([main.id]);
    const items = [{ itemId: main.id, makeIds: makesOf(main), itemQty: k.per[0] }];
    for (const [cat, per] of shuffle(k.acc).slice(0, int(4, 6))) {
      const pool = (byCat[cat] || []).filter((x) => !used.has(x.id));
      if (!pool.length) continue;
      const it = one(pool); used.add(it.id);
      items.push({ itemId: it.id, makeIds: makesOf(it), itemQty: r3(Math.max(0.01, per)) });
    }
    // a category may run dry; top up from any accessory category so every line has 5
    while (items.length < 5) {
      const pool = Object.values(byCat).flat().filter((x) => !used.has(x.id));
      const it = one(pool); used.add(it.id);
      items.push({ itemId: it.id, makeIds: makesOf(it), itemQty: 1 });
    }
    boq.push({ estPct: one([1, 1, 1, 1.05, 1.1]), items });
  }
  return { lines, boq };
}
