// Photo gallery: place + tag filters and the photo viewer.
// The markup (cards, filter buttons, viewer) is rendered by build.js
// from src/categories/<slug>.json; this script only adds behaviour.
(function () {
  const gallery = document.querySelector('.gallery');
  const viewer = document.querySelector('.viewer');
  if (!gallery || !viewer) return;

  const page = document.querySelector('.page');
  const cards = Array.from(gallery.querySelectorAll('.photo-card'));
  const cardTags = new Map(cards.map((card) => [card, (card.dataset.tags || '').split(',').filter(Boolean)]));
  const placeButtons = Array.from(gallery.querySelectorAll('[data-filter-place]'));
  const tagButtons = Array.from(gallery.querySelectorAll('[data-filter-tag]'));
  const tagGroup = gallery.querySelector('[data-tag-group]');
  const empty = gallery.querySelector('.gallery__empty');
  const grid = gallery.querySelector('.photo-grid');

  // Matches --dur-fast in tokens.css; no waiting for visitors who ask for reduced motion.
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fadeTime = () => (reduceMotion.matches ? 0 : 180);

  const view = {
    image: viewer.querySelector('.viewer__image'),
    title: viewer.querySelector('.viewer__title'),
    description: viewer.querySelector('.viewer__description'),
    counter: viewer.querySelector('.viewer__counter'),
    shell: viewer.querySelector('.viewer__shell'),
    media: viewer.querySelector('.viewer__media'),
    close: viewer.querySelector('.viewer__close'),
    prev: viewer.querySelector('.viewer__nav--prev'),
    next: viewer.querySelector('.viewer__nav--next'),
    meta: viewer.querySelector('.viewer__meta'),
    tags: viewer.querySelector('.viewer__tags'),
    fields: Array.from(viewer.querySelectorAll('[data-field]')),
  };

  const filters = { place: 'all', tag: 'all' };
  let visible = [];
  let current = 0;

  // ---- Filters -----------------------------------------------------------

  const inPlace = (card) => filters.place === 'all' || card.dataset.country === filters.place;

  // The search page has no filter buttons here: search.js decides which cards show, and in what order.
  const searched = !placeButtons.length;

  function applyFilters() {
    if (searched) return;
    let shown = 0;
    cards.forEach((card) => {
      const match = inPlace(card) && (filters.tag === 'all' || cardTags.get(card).includes(filters.tag));
      card.hidden = !match;
      if (match) shown += 1;
    });

    // Only offer tags that have photos in the selected place.
    // The active tag always stays visible so the current filter is never hidden.
    const available = new Set();
    cards.forEach((card) => {
      if (inPlace(card)) cardTags.get(card).forEach((tag) => available.add(tag));
    });
    let tagsShown = 0;
    tagButtons.forEach((button) => {
      const tag = button.dataset.filterTag;
      const keep = tag === 'all' || tag === filters.tag || available.has(tag);
      button.hidden = !keep;
      if (keep && tag !== 'all') tagsShown += 1;
    });
    if (tagGroup) tagGroup.hidden = tagsShown === 0;

    if (empty) empty.hidden = shown > 0;
  }

  // The cards that remain after a filter click fade in (see .is-filtering in gallery.css).
  function fadeInCards() {
    if (!grid) return;
    grid.classList.remove('is-filtering');
    void grid.offsetWidth; // restart the animation on every click
    grid.classList.add('is-filtering');
  }
  if (grid) grid.addEventListener('animationend', (e) => {
    if (e.target.classList.contains('photo-card')) grid.classList.remove('is-filtering');
  });

  function setFilter(key, value) {
    filters[key] = value;
    const buttons = key === 'place' ? placeButtons : tagButtons;
    const attribute = key === 'place' ? 'filterPlace' : 'filterTag';
    buttons.forEach((b) => b.classList.toggle('is-active', b.dataset[attribute] === value));
  }

  placeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      setFilter('place', button.dataset.filterPlace);
      applyFilters();
      fadeInCards();
    });
  });
  tagButtons.forEach((button) => {
    button.addEventListener('click', () => {
      setFilter('tag', button.dataset.filterTag);
      applyFilters();
      fadeInCards();
    });
  });

  function resetFilters() {
    setFilter('place', 'all');
    setFilter('tag', 'all');
    applyFilters();
  }

  if (empty) empty.querySelector('.gallery__empty-reset').addEventListener('click', resetFilters);

  // ---- Credibility -------------------------------------------------------
  // Diamonds and label above the photo's title. Pointing at them, tapping or pressing Enter opens a
  // panel with the score and its points; on touch and narrow screens it comes up from the bottom.

  const credibility = viewer.querySelector('.credibility');
  const levels = JSON.parse(credibility.dataset.levels);
  const cred = {
    button: credibility.querySelector('.credibility__button'),
    diamonds: Array.from(credibility.querySelectorAll('.credibility__diamonds path')),
    label: credibility.querySelector('.credibility__label'),
    backdrop: credibility.querySelector('.credibility__backdrop'),
    tip: credibility.querySelector('.credibility__tip'),
    title: credibility.querySelector('.credibility__title'),
    score: credibility.querySelector('.credibility__score'),
    text: credibility.querySelector('.credibility__text'),
    points: credibility.querySelector('.credibility__points'),
    rows: Array.from(credibility.querySelectorAll('.credibility__row')),
  };
  const asSheet = window.matchMedia('(hover: none), (max-width: 600px)'); // as in gallery.css

  function renderCredibility(json) {
    credibility.hidden = !json; // a photo without a score shows nothing
    if (!json) return;
    const { level, score, points } = JSON.parse(json);
    const { label, text } = levels[level];
    cred.diamonds.forEach((diamond, i) => diamond.classList.toggle('is-on', i <= level));
    cred.label.textContent = label;
    cred.button.setAttribute('aria-label', `Credibility: ${label}, ${score} out of 100. More about this score`);
    cred.title.textContent = label;
    cred.score.textContent = `${score} out of 100`;
    cred.text.textContent = text;
    cred.points.hidden = !points;
    cred.rows.forEach((row) => {
      const value = points && points[row.dataset.points];
      row.hidden = value === undefined; // only a photo with a caption bonus has the Caption row
      if (row.hidden) return;
      row.style.setProperty('--share', value / row.dataset.max);
      row.querySelector('dd').textContent = `${value}/${row.dataset.max}`;
    });
  }

  function openTip() {
    if (!cred.tip.hidden) return;
    cred.tip.hidden = false;
    cred.backdrop.hidden = !asSheet.matches;
    cred.button.setAttribute('aria-expanded', 'true');
    if (asSheet.matches) return;
    // Centred under the label and kept on screen; above it when there is no room below.
    const label = cred.button.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = cred.tip;
    const left = Math.max(12, Math.min(label.left + label.width / 2 - width / 2, window.innerWidth - width - 12));
    const below = label.bottom + 8;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, label.top - height - 8) : below;
    cred.tip.style.setProperty('--tip-left', `${left}px`);
    cred.tip.style.setProperty('--tip-top', `${top}px`);
  }

  function closeTip() {
    if (cred.tip.hidden) return;
    if (cred.tip.contains(document.activeElement)) cred.button.focus({ preventScroll: true });
    cred.tip.hidden = true;
    cred.backdrop.hidden = true;
    cred.button.setAttribute('aria-expanded', 'false');
  }

  cred.button.addEventListener('click', openTip);
  credibility.querySelector('.credibility__close').addEventListener('click', closeTip);
  [cred.button, cred.tip].forEach((el) => {
    el.addEventListener('mouseenter', () => { if (!asSheet.matches) openTip(); });
    // The wait lets the pointer cross the gap between the label and the panel.
    el.addEventListener('mouseleave', () => setTimeout(() => {
      if (!asSheet.matches && !cred.button.matches(':hover') && !cred.tip.matches(':hover')) closeTip();
    }, 200));
  });
  credibility.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !credibility.contains(event.relatedTarget)) closeTip();
  });
  viewer.addEventListener('click', (event) => {
    if (!cred.button.contains(event.target) && !cred.tip.contains(event.target)) closeTip();
  });
  // The panel is placed once, when it opens, so it closes if the label moves away from it.
  const closeFloatingTip = () => { if (!asSheet.matches) closeTip(); };
  viewer.addEventListener('scroll', closeFloatingTip, { capture: true, passive: true });
  window.addEventListener('resize', closeFloatingTip);

  // ---- Viewer ------------------------------------------------------------

  const isOpen = () => viewer.classList.contains('is-open');
  const photoHash = (card) => (card.dataset.id ? `#photo-${card.dataset.id}` : '');
  const cardFromHash = () => {
    const match = location.hash.match(/^#photo-(.+)$/);
    return match ? cards.find((card) => card.dataset.id === decodeURIComponent(match[1])) : null;
  };

  // A blank image exactly the size of the full photo (data-full-size, from build.js),
  // so the thumbnail can stand in for it without a jump in size.
  function previewBox(card) {
    const [w, h] = (card.dataset.fullSize || '').split('x').map(Number);
    if (!w || !h) return null;
    return `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'/%3E`;
  }

  // Text and image change together, so a caption never sits under the previous photo.
  // With `preview`, the thumbnail is shown stretched until the full photo is swapped in.
  function render(card, { preview = false } = {}) {
    const data = card.dataset;
    const img = card.querySelector('img');
    const box = preview && previewBox(card);
    view.image.style.backgroundImage = box ? `url("${img.currentSrc || img.src}")` : '';
    view.image.src = box || fullSrc(card);
    view.image.alt = img.alt || data.title || '';
    renderCredibility(data.credibility);
    view.title.textContent = data.title || 'Untitled photo';
    // Fields the photo has no data for are left out, not shown as "Unknown".
    let anyField = false;
    view.fields.forEach((dd) => {
      let value = data[dd.dataset.field] || '';
      if (dd.dataset.field === 'year' && /^\d+(st|nd|rd|th)$/.test(value)) value += ' century';
      dd.textContent = value;
      dd.parentElement.hidden = !value;
      if (value) anyField = true;
    });
    view.meta.hidden = !anyField;
    const tags = (data.tagsDisplay || '').split(', ').filter(Boolean);
    view.tags.replaceChildren(...tags.map((tag) => {
      const li = document.createElement('li');
      if (gallery.dataset.tagLink) { // on the search page a tag shows every photo that has it
        const link = document.createElement('a');
        link.href = gallery.dataset.tagLink + encodeURIComponent(tag);
        link.textContent = tag;
        li.append(link);
      } else li.textContent = tag;
      return li;
    }));
    view.tags.hidden = !tags.length;
    view.description.textContent = data.description || '';
    view.description.hidden = !data.description;
    view.counter.textContent = `${current + 1} / ${visible.length}`;
    view.shell.scrollTop = 0;
    view.prev.disabled = visible.length <= 1;
    view.next.disabled = visible.length <= 1;
  }

  // Once a photo is showing, the photos either side of it start downloading,
  // so Next/Previous usually find them already in the browser cache.
  const fullSrc = (card) => card.dataset.full || card.querySelector('img').src;
  const fetched = new Set();
  let neighbours = []; // keeps the in-flight downloads referenced
  function preloadNeighbours() {
    if (visible.length < 2) return;
    neighbours = [1, -1]
      .map((delta) => fullSrc(visible[(current + delta + visible.length) % visible.length]))
      .filter((src) => !fetched.has(src))
      .map((src) => {
        fetched.add(src);
        const img = new Image();
        img.decoding = 'async';
        img.src = src;
        return img;
      });
  }

  // For the search log (search-log.js): which photo is shown, and whether its full copy arrived.
  const tell = (type, card, ok) => gallery.dispatchEvent(new CustomEvent(type, { bubbles: true, detail: { id: card.dataset.id, ok } }));

  let loading = 0;
  function show({ wait }) {
    const card = visible[current];
    if (!card) return;
    closeTip();
    const token = ++loading;
    tell('photo:shown', card);
    if (!wait) {
      viewer.classList.remove('is-loading');
      render(card, { preview: true });
      // The full photo downloads, then replaces the thumbnail; then the neighbours load.
      const full = new Image();
      full.onload = () => tell('photo:loaded', card, true);
      full.onerror = () => tell('photo:loaded', card, false);
      full.src = fullSrc(card);
      full.decode().catch(() => {}).then(() => {
        if (token !== loading) return;
        view.image.src = full.src;
        preloadNeighbours();
      });
      return;
    }
    // Crossfade: the current photo and text fade down, and stay dim until the next
    // photo has downloaded; then the new ones are put in and fade up.
    viewer.classList.add('is-loading');
    const next = new Image();
    const downloaded = new Promise((resolve) => {
      next.onload = () => { tell('photo:loaded', card, true); resolve(); };
      next.onerror = () => { tell('photo:loaded', card, false); resolve(); };
    });
    next.src = fullSrc(card);
    const fadedOut = new Promise((resolve) => setTimeout(resolve, fadeTime()));
    Promise.all([downloaded, fadedOut]).then(() => {
      if (token !== loading) return; // the visitor already moved on
      render(card);
      requestAnimationFrame(() => viewer.classList.remove('is-loading'));
      preloadNeighbours();
    });
  }

  // Back button: opening a photo adds a history entry, so Back closes the viewer
  // instead of leaving the page. Moving between photos replaces that entry.
  const ownsHistoryEntry = () => Boolean(history.state && history.state.txydeViewer);
  let opener = null;

  // The photos Next and Previous go through, in the order they stand on the page.
  function listVisible(card) {
    visible = Array.from(gallery.querySelectorAll('.photo-card')).filter((c) => !c.hidden);
    if (!visible.includes(card)) visible = [card]; // a shared link to a photo the search leaves out
    current = visible.indexOf(card);
  }

  // search.js has changed the results: a photo opened from a link now belongs to them.
  gallery.addEventListener('search:results', () => {
    if (!isOpen()) return;
    listVisible(visible[current]);
    view.counter.textContent = `${current + 1} / ${visible.length}`;
    view.prev.disabled = view.next.disabled = visible.length <= 1;
  });

  function open(card, { fromHistory = false } = {}) {
    if (card.hidden) resetFilters();
    listVisible(card);

    if (!fromHistory) history.pushState({ txydeViewer: true }, '', photoHash(card) || location.href);
    if (isOpen()) return show({ wait: true });

    opener = document.activeElement;
    view.image.src = 'data:,'; // don't flash the last photo viewed
    viewer.classList.add('is-open');
    viewer.classList.remove('details-hidden');
    viewer.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    document.body.classList.add('viewer-open');
    if (page) page.inert = true;
    show({ wait: false });
    view.close.focus({ preventScroll: true });
  }

  function hide() {
    closeTip();
    loading += 1;
    viewer.classList.remove('is-open', 'is-loading'); // details-hidden is reset on the next open, so the column doesn't slide back during the fade-out
    viewer.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    document.body.classList.remove('viewer-open');
    if (page) page.inert = false;
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    opener = null;
  }

  function close() {
    if (!isOpen()) return;
    if (ownsHistoryEntry()) {
      history.back(); // popstate below hides the viewer
    } else {
      // Opened from a shared link: drop the photo from the address and stay on the page.
      history.replaceState(null, '', location.pathname + location.search);
      hide();
    }
  }

  function step(delta) {
    if (!visible.length) return;
    current = (current + delta + visible.length) % visible.length;
    const hash = photoHash(visible[current]);
    if (hash) history.replaceState(history.state, '', hash);
    show({ wait: true });
  }

  // Once the viewer has faded out, drop its photo so it can't flash on the next open.
  viewer.addEventListener('transitionend', (event) => {
    if (event.target !== viewer || isOpen()) return;
    view.image.removeAttribute('src');
    view.image.style.backgroundImage = '';
  });

  window.addEventListener('popstate', () => {
    const card = cardFromHash();
    if (card) open(card, { fromHistory: true });
    else if (isOpen()) hide();
  });

  cards.forEach((card) => {
    card.querySelector('.photo-card__trigger').addEventListener('click', () => open(card));
  });

  view.close.addEventListener('click', close);
  view.prev.addEventListener('click', () => step(-1));
  view.next.addEventListener('click', () => step(1));
  viewer.querySelector('.viewer__hide-details').addEventListener('click', () => {
    viewer.classList.add('details-hidden');
  });
  viewer.querySelector('.viewer__show-details').addEventListener('click', () => {
    viewer.classList.remove('details-hidden');
  });
  viewer.addEventListener('click', (event) => {
    if (event.target === viewer) close();
  });

  document.addEventListener('keydown', (event) => {
    if (!isOpen()) return;
    if (event.key === 'Escape') {
      if (cred.tip.hidden) close();
      else closeTip();
    }
    if (event.key === 'ArrowLeft') step(-1);
    if (event.key === 'ArrowRight') step(1);
  });

  // Swipe left/right on the photo to move between photos (touch screens).
  let touchStart = null;
  view.media.addEventListener('touchstart', (event) => {
    touchStart = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  }, { passive: true });
  view.media.addEventListener('touchend', (event) => {
    if (!touchStart) return;
    const dx = event.changedTouches[0].clientX - touchStart.x;
    const dy = event.changedTouches[0].clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  }, { passive: true });

  // ---- Start -------------------------------------------------------------

  // Thumbnails fade in as they finish loading. Ones already loaded are marked first,
  // in the same step, so they never blink.
  if (grid) {
    grid.querySelectorAll('.photo-card__image').forEach((img) => {
      const done = () => img.classList.add('is-loaded');
      if (img.complete) done();
      else {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
    grid.classList.add('fade-images');
  }

  applyFilters();
  const linked = cardFromHash();
  if (linked) open(linked, { fromHistory: true });
})();
