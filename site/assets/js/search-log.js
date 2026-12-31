// The search log, for the trial on the preview: what testers searched for, how many photos they got,
// which ones they opened and whether the images loaded. Rows go to the "Searches" tab of the
// operations sheet (describe/apps-script/Searches.gs). search.js says when a search changes and
// gallery.js when a photo is shown; nothing here changes how the search works.
//
// The address comes from data-log on the search bar. Without one (the local dev server) nothing is
// sent, and each row is printed in the browser's console instead.
(function () {
  const form = document.querySelector('.search-bar');
  if (!form) return;

  const ENDPOINT = form.dataset.log || '';
  const SETTLE = 2000; // typing has to stop this long before the words count as a search
  const UPDATE = 6000; // later news about a search (photos opened, images) is sent this long after the last change
  const SLOW = 5000; // an image that takes longer than this is slow
  const RESUME = 30 * 60 * 1000; // from the home page to the results, or after a reload, it is still the same search
  const PAGE = form.classList.contains('search-bar--page') ? 'results' : 'home';

  // Storage can be blocked; the log then works without a memory between pages.
  const store = (area) => ({
    get(name) { try { return window[area].getItem(name) || ''; } catch { return ''; } },
    set(name, value) { try { if (value) window[area].setItem(name, value); else window[area].removeItem(name); } catch { /* not kept */ } },
  });
  const device = store('localStorage');
  const tab = store('sessionStorage');

  const code = (length) => Array.from(crypto.getRandomValues(new Uint8Array(length)), (n) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 32]).join('');
  let testerCode = device.get('txyde-tester-code');
  if (!testerCode) device.set('txyde-tester-code', (testerCode = code(5)));

  let record = null; // the search being logged
  let waiting = null; // a search still being typed
  let settleTimer = 0;
  let updateTimer = 0;

  // ---- Images: asked for by this search, and how each one went ---------------
  // "images" maps a key to { at, ms, failed }. An image with no result yet is slow once SLOW has passed.
  const inView = new Set();
  const states = new Map();
  // While the next search is being typed, the photos on screen are already its own; begin() counts them.
  const seen = (key) => { if (record && !waiting) record.images.set(key, states.get(key)); };
  function asked(key) {
    if (!states.has(key)) states.set(key, { at: performance.now(), ms: null, failed: false });
    seen(key);
  }
  function answered(key, ok) {
    const state = states.get(key);
    if (!state || state.ms != null) return;
    state.ms = performance.now() - state.at;
    state.failed = !ok;
    later();
  }
  function imageCounts() {
    const { base, images } = record;
    const counts = { ...base };
    images.forEach(({ at, ms, failed }) => {
      counts.shown += 1;
      if (failed) counts.failed += 1;
      else if ((ms ?? performance.now() - at) > SLOW) counts.slow += 1;
    });
    return counts;
  }

  const grid = document.querySelector('.search-page .photo-grid');
  if (grid && 'IntersectionObserver' in window) {
    const watcher = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
      const key = target.src;
      if (!isIntersecting) {
        inView.delete(key);
        // Scrolled past or filtered out before it had a fair chance to load: that says nothing.
        const state = states.get(key);
        if (state && state.ms == null && performance.now() - state.at < SLOW) {
          states.delete(key);
          if (record) record.images.delete(key);
        }
        return;
      }
      inView.add(key);
      asked(key);
      if (target.complete) answered(key, target.naturalWidth > 0);
      later();
    }));
    grid.querySelectorAll('.photo-card__image').forEach((img) => {
      img.addEventListener('load', () => answered(img.src, true));
      img.addEventListener('error', () => answered(img.src, false));
      watcher.observe(img);
    });
  }

  // ---- Sending ----------------------------------------------------------------
  function payload() {
    const images = imageCounts();
    return {
      action: 'logSearch',
      search: record.id,
      tester: device.get('txyde-tester'),
      code: testerCode,
      words: record.words,
      filters: record.filters,
      results: record.results,
      opened: record.opened.join(', '),
      imagesShown: images.shown,
      imagesFailed: images.failed,
      imagesSlow: images.slow,
      device: matchMedia('(pointer: coarse)').matches ? 'phone or tablet' : 'computer',
      page: record.page,
      problem: record.problem,
    };
  }
  function send() {
    clearTimeout(updateTimer);
    updateTimer = 0;
    if (!record) return;
    const body = payload();
    const text = JSON.stringify(body);
    if (text !== record.sent) {
      record.sent = text;
      record.version += 1; // the sheet ignores an update that arrives after a newer one
      const message = JSON.stringify({ ...body, version: record.version });
      if (!ENDPOINT) console.info('Search log (not sent from here):', body);
      else {
        // keepalive lets it finish after the page has gone. A failure is ignored: the search goes on.
        fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true, body: message }).catch(() => {});
      }
    }
    const { images, ...rest } = record;
    tab.set('txyde-search', JSON.stringify({ ...rest, base: imageCounts(), at: Date.now() }));
  }
  function later() {
    if (!record) return;
    clearTimeout(updateTimer);
    updateTimer = setTimeout(send, UPDATE);
  }

  // ---- Searches ---------------------------------------------------------------
  const keyOf = (s) => `${s.words.toLowerCase()}|${s.filters}`;

  function begin(search) {
    send(); // the last news of the search before
    record = { ...search, id: code(10), page: PAGE, opened: [], problem: '', version: 0, sent: '', base: { shown: 0, failed: 0, slow: 0 }, images: new Map() };
    inView.forEach((key) => asked(key));
    send();
    later();
  }
  function settle() {
    clearTimeout(settleTimer);
    const next = waiting;
    waiting = null;
    if (next && !(record && keyOf(record) === keyOf(next))) begin(next);
  }

  // The same search carried on from the home page, or from before a reload.
  let kept = null;
  try { kept = JSON.parse(tab.get('txyde-search') || 'null'); } catch { /* start afresh */ }
  if (kept && Date.now() - kept.at > RESUME) kept = null;

  window.TxydeSearchLog = {
    // The search as it stands now: { words, filters, results }. Called on every change.
    changed(search) {
      clearTimeout(settleTimer);
      waiting = null;
      if (!search.words && !search.filters) { // the bar was emptied, so what is opened next belongs to no search
        send();
        record = null;
        tab.set('txyde-search', '');
        return;
      }
      if (kept && keyOf(kept) === keyOf(search)) {
        record = { ...kept, page: kept.page === PAGE ? PAGE : 'home, then results', images: new Map() };
        inView.forEach((key) => asked(key));
        later();
      }
      kept = null;
      if (record && keyOf(record) === keyOf(search)) return;
      waiting = search;
      settleTimer = setTimeout(settle, SETTLE);
    },
    settle, // Enter was pressed
    // The search data did not arrive, so nobody could search at all.
    broken(words) {
      begin({ words, filters: '', results: '' });
      record.problem = 'The search did not load';
      send();
    },
  };

  document.addEventListener('photo:shown', ({ detail: { id } }) => {
    settle();
    if (!record || !id) return;
    if (!record.opened.includes(id)) record.opened.push(id);
    asked(`full-${id}`);
    later();
  });
  document.addEventListener('photo:loaded', ({ detail: { id, ok } }) => answered(`full-${id}`, ok));

  // Leaving the page, or switching to another app on a phone.
  const leave = () => { settle(); send(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); });
  window.addEventListener('pagehide', leave);

  // ---- The tester's name, if they want to give it -----------------------------
  const nameForm = document.querySelector('.search-tester');
  if (nameForm) {
    const input = nameForm.querySelector('input');
    const button = nameForm.querySelector('button');
    const status = nameForm.querySelector('[role="status"]');
    input.value = device.get('txyde-tester');
    nameForm.hidden = false;
    nameForm.addEventListener('submit', (e) => {
      e.preventDefault();
      device.set('txyde-tester', input.value.trim());
      status.textContent = input.value.trim() ? 'Saved' : 'Name removed';
      button.focus();
      send();
    });
    input.addEventListener('input', () => { status.textContent = ''; });
  }
})();
