/*
 * The redesigned AJ Power ERP, as built and agreed in the prototype.
 *
 * The screens are the prototype's own files, unchanged: classic scripts
 * that hang their parts on window (ERP, UI, SCR) and draw with React and
 * htm. They are loaded here in the prototype's order. The globals they
 * expect are set first by ./globals.js; ES modules run in import order,
 * so every file finds what the one before it left.
 *
 * Phase 1 (this): the prototype as it was, on its sample data.
 * Phase 2: the data comes from the API instead (see REDESIGN.md).
 */
import './globals.js';
import './styles.css';
import './xlsx.js';
import './data.js';
import './logic.js';
import './reports.js';
import './analytics.js';
import './mgmt.js';
import './site-reports.js';
import './store-reports.js';
import './pdf.js';
import './ui.js';
import './screens-common.js';
import './screens-site.js';
import './screens-supply.js';
import './screens-store.js';
import './screens-proc.js';
import './screens-plan.js';
import './screens-trends.js';
import './screens-mgmt.js';
import './app.js';
