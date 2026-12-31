/**
 * TXYDE search log: what testers searched for on the preview.
 *
 * Keeps one "Searches" tab in the operations sheet, with one row per search. The search page
 * (assets/js/search-log.js) adds a row when a search settles and updates it when photos are opened
 * or images fail. The "notes" column is for the team; nothing here writes to it after the row is made.
 *
 * Same project and web app as Code.gs, which routes the requests here BEFORE checking the review key:
 * the page is public, so it cannot hold the key. That is why this file only ever adds a row, or
 * updates a recent one, in this one tab, cuts every value short, never sends anything back, and stops
 * for the day at a limit.
 */

const SEARCHES_SHEET = 'Searches';
const SEARCH_COLUMNS = [
  'time', 'tester', 'words', 'filters', 'results', 'photos opened', 'images shown', 'images failed',
  'images slow', 'device', 'page', 'problem', 'code', 'search', 'version', 'notes',
];
const NEW_SEARCHES_A_DAY = 1000;
const REQUESTS_A_DAY = 6000;
const RECENT_SEARCHES = 300; // only rows this close to the end can still be updated

function logSearch(body) {
  const id = String(body.search || '');
  const version = Number(body.version);
  if (!/^[A-Z2-9]{10}$/.test(id) || !(version >= 1 && version < 10000)) throw new Error('Not a search');

  // Reviews use the same lock and matter more, so a search that cannot get it soon is dropped.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) throw new Error('Busy');
  try {
    const s = searchesSheet();
    const last = s.getLastRow();
    const count = Math.min(RECENT_SEARCHES, last - 1);
    const idCol = SEARCH_COLUMNS.indexOf('search') + 1;
    const recent = count > 0 ? s.getRange(last - count + 1, idCol, count, 2).getValues() : []; // search, version
    const at = recent.findIndex((row) => String(row[0]) === id);
    if (!underLimit(at < 0)) throw new Error('Daily limit reached');
    if (at >= 0 && Number(recent[at][1]) >= version) return {}; // an older update that arrived late

    const row = [
      text(body.tester, 40) || text('Tester ' + String(body.code || '').slice(0, 5), 12), text(body.words, 200), text(body.filters, 400),
      whole(body.results), text(String(body.opened || '').replace(/[^0-9, ]/g, ''), 600),
      whole(body.imagesShown), whole(body.imagesFailed), whole(body.imagesSlow),
      text(body.device, 20), text(body.page, 20), text(body.problem, 60), text(body.code, 5), id, version,
    ];
    if (at >= 0) {
      s.getRange(last - count + 1 + at, 2, 1, row.length).setValues([row]); // the time stays that of the search
    } else {
      s.getRange(last + 1, 1, 1, row.length + 1).setValues([[new Date()].concat(row)]);
    }
    return {};
  } finally {
    lock.releaseLock();
  }
}

/** Text from the page, cut short. A leading apostrophe keeps the sheet from running it as a formula. */
function text(value, max) {
  const t = String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
  return t ? "'" + t : '';
}

function whole(value) {
  const n = Math.floor(Number(value));
  return value === '' || value == null || !(n >= 0 && n < 100000) ? '' : n;
}

function underLimit(isNew) {
  const properties = PropertiesService.getScriptProperties();
  const today = new Date().toISOString().slice(0, 10);
  let used = {};
  try { used = JSON.parse(properties.getProperty('SEARCHES_TODAY') || '{}'); } catch (err) { /* start again */ }
  if (used.day !== today) used = { day: today, requests: 0, added: 0 };
  if (used.requests >= REQUESTS_A_DAY || (isNew && used.added >= NEW_SEARCHES_A_DAY)) return false;
  used.requests += 1;
  if (isNew) used.added += 1;
  properties.setProperty('SEARCHES_TODAY', JSON.stringify(used));
  return true;
}

function searchesSheet() {
  const b = opsBook();
  let s = b.getSheetByName(SEARCHES_SHEET);
  if (!s) {
    s = b.insertSheet(SEARCHES_SHEET);
    s.getRange(1, 1, 1, SEARCH_COLUMNS.length).setValues([SEARCH_COLUMNS]).setFontWeight('bold');
    s.setFrozenRows(1);
    s.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm');
  }
  return s;
}
