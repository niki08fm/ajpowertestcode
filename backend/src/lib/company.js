'use strict';
/**
 * AJ Power Solutions as it appears on its papers: the letterhead, and the
 * terms and conditions a purchase order starts from (Procurement edits them
 * on every order before it goes; they are kept on the order).
 */
const COMPANY = {
  name: 'AJ Power Solutions',
  tagline: 'Specialized in HT and LT Electrical Installation',
  web: 'www.ajpowersolutions.com',
  email: 'hyd@ajpowersolutions.com',
  phone: '+91-8197496989 / 7032901979',
};

/** The terms every order starts from (from AJ Power's own purchase order). {days} is the supplier's credit. */
const DEFAULT_TERMS = [
  { title: 'Basic price', text: 'Prices are net and firm, ex our project site. No increase in the unit rate, for whatever reason, will be entertained until the project is complete; the prices hold till then.' },
  { title: 'GST', text: 'The GST amount is to be shown separately on your tax invoice.' },
  { title: 'Packing, forwarding, handling and freight', text: 'Packing, forwarding, handling and delivery are included, on your account, up to the delivery location.' },
  { title: 'Delivery schedule', text: 'As per the dates on this order, from the date of the purchase order.' },
  { title: 'Payment', text: '100% payment within {days} days of delivery of the material and receipt of the original tax invoice.' },
  { title: 'Guarantee / warranty', text: '24 months from the date of electrical commissioning or 18 months from the date of delivery, whichever is earlier. The supplier shall replace or repair any defect or damage from manufacturing defects during the guarantee period free of cost.' },
  { title: 'Breakages / damage', text: 'Material is to be delivered in original, road-worthy packing. Any damage found on opening the packages at site, even during installation at a later date, will be returned to you for replacement by new material free of cost.' },
  { title: 'Test certificates', text: 'One set of factory test certificates is to be furnished with a guarantee certificate along with each dispatch.' },
  { title: 'Quality check', text: 'Material not found satisfactory in quality has to be replaced by new material of acceptable quality. Further supply must be of the approved quality only, failing which we may cancel the order.' },
];

const termsFor = (days) => DEFAULT_TERMS.map((t) => ({ ...t, text: t.text.replace('{days}', String(days || 30)) }));

module.exports = { COMPANY, DEFAULT_TERMS, termsFor };
