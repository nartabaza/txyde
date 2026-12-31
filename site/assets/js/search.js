// The search bar on the home page and the results page (/search/). The matching is in search-engine.js.
(function () {
  const { create, cut, emptyState, KINDS, STOP, norm } = window.TxydeSearch;
  const form = document.querySelector('.search-bar');
  if (!form) return;

  const PAGE = form.classList.contains('search-bar--page');
  const KIND_LABEL = {
    category: 'Category', collection: 'Area', place: 'Place', period: 'Period',
    tag: 'Tag', media: 'Media type', credibility: 'Credibility',
  };
  const input = form.querySelector('.search-field__input');
  const mirror = form.querySelector('.search-field__mirror span');
  const clear = form.querySelector('.search-field__clear');
  const state = emptyState();
  const log = window.TxydeSearchLog; // the trial's search log, search-log.js
  let engine = null;
  let last = null; // the latest result of engine.run

  const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const plural = (n) => `${n} photo${n === 1 ? '' : 's'}`;
  const about = (p) => [[p.locality || p.region, p.country].filter(Boolean).join(', '), p.year && engine.label('period', p.year)]
    .filter(Boolean).join(' · ');

  let loading = null;
  const load = () => (loading ||= fetch(form.dataset.search)
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((data) => { engine = create(data); })
    .catch((error) => { loading = null; throw error; }));

  // ---- The state as an address, so a search can be shared -----------------
  function toQuery() {
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q.trim());
    KINDS.forEach((k) => state.picked[k].forEach((v) => params.append(k, v)));
    state.keep.forEach((v) => params.append('word', v));
    if (state.sort !== 'best') params.set('sort', state.sort);
    const text = params.toString();
    return text ? `?${text}` : '';
  }
  function fromQuery() {
    const params = new URLSearchParams(location.search);
    state.q = params.get('q') || '';
    KINDS.forEach((k) => { state.picked[k] = new Set(params.getAll(k).filter((v) => engine.values[k].includes(v))); });
    state.keep = new Set(params.getAll('word'));
    const sort = params.get('sort');
    if (['oldest', 'newest', 'title'].includes(sort)) state.sort = sort;
  }

  // ---- Showing what matched ----------------------------------------------
  function marked(text) {
    if (!last.matched.size) return escape(text);
    return String(text).split(/([\p{L}\p{N}]+)/u)
      .map((part, i) => (i % 2 && last.matched.has(engine.term(part)) ? `<mark>${escape(part)}</mark>` : escape(part))).join('');
  }
  // The part of a description around the first matching word, or nothing.
  function snippet(text) {
    const hit = [...text.matchAll(/[\p{L}\p{N}]+/gu)].find((m) => last.matched.has(engine.term(m[0])));
    if (!hit) return '';
    const start = Math.max(0, hit.index - 40);
    let part = text.slice(start, start + 120);
    if (start) part = `…${part.replace(/^\S*\s/, '')}`;
    if (start + 120 < text.length) part = `${part.replace(/\s\S*$/, '')}…`;
    return marked(part);
  }

  // "12 photos from Adygea, 20th century, with the words “mask”"
  function sentence() {
    const { chosen, text, results } = last;
    const either = (kind) => [...chosen[kind]].map((v) => `<b>${escape(engine.label(kind, v))}</b>`).join(' or ');
    const parts = [
      chosen.category.size && ` in ${either('category')}`,
      chosen.collection.size && ` from the ${either('collection')}`,
      chosen.place.size && ` from ${either('place')}`,
      chosen.period.size && `, ${either('period')}`,
      chosen.tag.size && `, tagged ${[...chosen.tag].map((t) => `<b>${escape(t)}</b>`).join(' and ')}`,
      chosen.media.size && `, recorded as ${either('media')}`,
      chosen.credibility.size && `, rated ${either('credibility')}`,
      text && `, matching ${text.split(' or ').map((t) => `“${escape(t)}”`).join(' or ')}`,
    ].filter(Boolean).join('');
    return `${plural(results.length)}${parts}`;
  }

  // Words that act as filters are tinted where they stand. The input's own letters are transparent
  // and this copy behind it shows them, in the same font and size.
  function renderField() {
    if (input.value !== state.q) input.value = state.q;
    clear.hidden = !state.q;
    let html = '';
    let at = 0;
    (last ? last.found : []).forEach((m) => {
      html += `${escape(state.q.slice(at, m.start))}<span class="search-field__filter">${escape(state.q.slice(m.start, m.end))}</span>`;
      at = m.end;
    });
    mirror.innerHTML = html + escape(state.q.slice(at));
    alignMirror();
  }
  const alignMirror = () => { mirror.style.transform = `translateX(${-input.scrollLeft}px)`; };
  ['scroll', 'keyup', 'click', 'select', 'blur'].forEach((type) =>
    input.addEventListener(type, () => requestAnimationFrame(alignMirror)));
  form.classList.add('is-ready');

  const suggestions = () => engine.suggest(state, last.found, last.tokens);
  function take({ kind, value, start, end }) {
    state.q = cut(state.q, start, end);
    state.picked[kind].add(value);
  }

  function update() {
    if (engine) last = engine.run(state);
    renderField();
    if (!engine) return;
    if (PAGE) renderPage();
    else renderDrop();
    log?.changed({
      words: state.q.trim(),
      filters: KINDS.flatMap((k) => [...last.filters[k]].map((v) => `${KIND_LABEL[k]}: ${engine.label(k, v)}`)).join('; '),
      results: last.results.length,
    });
  }

  input.addEventListener('input', () => {
    state.q = input.value;
    if (!engine) load().then(update, () => {});
    update();
  });
  clear.addEventListener('click', () => {
    state.q = '';
    state.keep.clear();
    update();
    input.focus();
  });

  let renderDrop = () => {};
  let renderPage = () => {};
  if (PAGE) setUpPage();
  else setUpHome();

  // ---- Home page: suggestions and the first photos under the bar ----------
  function setUpHome() {
    const drop = form.querySelector('.search-drop');
    let options = [];
    let active = -1;
    const resultsPage = () => form.getAttribute('action') + toQuery();

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', drop.id);
    input.setAttribute('aria-expanded', 'false');

    function close() {
      drop.hidden = true;
      active = -1;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    }
    function setActive(i) {
      active = i;
      options.forEach((o, n) => o.setAttribute('aria-selected', String(n === i)));
      if (i < 0) return input.removeAttribute('aria-activedescendant');
      input.setAttribute('aria-activedescendant', options[i].id);
      options[i].scrollIntoView({ block: 'nearest' });
    }

    renderDrop = () => {
      const filtered = KINDS.some((k) => last.filters[k].size);
      if (document.activeElement !== input || !(last.text || filtered)) return close();
      const offers = suggestions();
      const { results } = last;
      const here = resultsPage();
      const option = (cls, href, html) => `<a class="search-drop__option ${cls}" role="option" aria-selected="false" tabindex="-1" href="${escape(here + href)}">${html}</a>`;
      const picked = KINDS.flatMap((k) => [...state.picked[k]].map((v) => ({ k, v })));

      drop.innerHTML =
        (picked.length ? `<div class="search-chips">${picked.map(({ k, v }) =>
          `<span class="search-chip"><small>${KIND_LABEL[k]}</small>${escape(engine.label(k, v))}<button type="button" data-kind="${k}" data-value="${escape(v)}" aria-label="Remove ${escape(engine.label(k, v))}">&times;</button></span>`).join('')}</div>` : '') +
        offers.map((o, i) => `<a class="search-drop__option search-drop__offer" role="option" aria-selected="false" tabindex="-1" href="#" data-offer="${i}"><small>${KIND_LABEL[o.kind]}</small>${escape(engine.label(o.kind, o.value))}<span class="search-drop__hint">Add as filter</span></a>`).join('') +
        results.slice(0, 4).map((p) => option('search-drop__photo', `#photo-${p.id}`,
          `<img src="${escape(p.thumb)}" alt="" width="64" height="48"><span><span class="search-drop__title">${marked(p.title)}</span><span class="search-drop__meta">${escape(about(p))}</span></span>`)).join('') +
        (results.length
          ? option('search-drop__all', '', `See all ${plural(results.length)}`)
          : '<p class="search-drop__none">No photos match all of this. Try fewer words.</p>');

      options = [...drop.querySelectorAll('.search-drop__option')];
      options.forEach((o, i) => { o.id = `search-option-${i}`; });
      active = -1;
      input.removeAttribute('aria-activedescendant');
      drop.offers = offers;
      const opening = drop.hidden;
      drop.hidden = false;
      // On a short screen the list would open below the edge: move the bar up to make room, once.
      if (opening && drop.getBoundingClientRect().bottom > window.innerHeight) {
        form.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      input.setAttribute('aria-expanded', 'true');
    };

    input.addEventListener('focus', () => { load().then(update, () => {}); });
    input.addEventListener('click', () => { if (drop.hidden && engine) update(); });
    input.addEventListener('blur', close);
    drop.addEventListener('mousedown', (e) => e.preventDefault()); // keep the focus in the bar
    drop.addEventListener('click', (e) => {
      const offer = e.target.closest('[data-offer]');
      const remove = e.target.closest('[data-kind]');
      if (!offer && !remove) return;
      e.preventDefault();
      if (offer) take(drop.offers[Number(offer.dataset.offer)]);
      else state.picked[remove.dataset.kind].delete(remove.dataset.value);
      update();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return close();
      if (drop.hidden || !options.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = options.length;
        setActive(e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n : active) - 1);
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        options[active].click();
      }
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      log?.settle();
      location.href = resultsPage();
    });
    // Coming back with the browser's Back button, the words are still in the bar.
    window.addEventListener('pageshow', () => { state.q = input.value; renderField(); });
  }

  // ---- Results page -------------------------------------------------------
  function setUpPage() {
    const page = document.querySelector('.search-page');
    const grid = page.querySelector('.photo-grid');
    const chips = page.querySelector('.search-chips');
    const panel = page.querySelector('.search-filters');
    const body = panel.querySelector('.search-filters__body');
    const status = page.querySelector('.search-status__text');
    const note = page.querySelector('.search-note');
    const empty = page.querySelector('.gallery__empty');
    const openButton = page.querySelector('.search-status__filters');
    const done = panel.querySelector('[data-done]');
    const sort = setUpSort(page.querySelector('.search-sort'));
    const cards = new Map([...grid.querySelectorAll('.photo-card')].map((c) => [Number(c.dataset.id), c]));
    const narrow = window.matchMedia('(max-width: 959px)'); // as in search.css

    // Each card gains a line with its place and period, and one with the words that matched.
    function fillCards() {
      engine.photos.forEach((p) => {
        const card = cards.get(p.id);
        const meta = document.createElement('p');
        meta.className = 'photo-card__meta';
        meta.textContent = about(p);
        const match = document.createElement('p');
        match.className = 'photo-card__match';
        card.append(meta, match);
      });
    }

    let order = '';
    function renderCards() {
      const { results } = last;
      results.forEach((p) => {
        const card = cards.get(p.id);
        card.querySelector('.photo-card__title').innerHTML = marked(p.title);
        const tags = last.matched.size ? p.tags.filter((t) => t.split(/[^\p{L}\p{N}]+/u).some((w) => last.matched.has(engine.term(w)))) : [];
        const match = card.querySelector('.photo-card__match');
        match.innerHTML = tags.length ? `Tagged ${tags.map(marked).join(', ')}` : last.matched.size ? snippet(p.description) : '';
        match.hidden = !match.innerHTML;
      });
      const next = results.map((p) => p.id).join();
      if (next === order) return;
      order = next;
      const shown = new Set(results.map((p) => p.id));
      cards.forEach((card, id) => { card.hidden = !shown.has(id); });
      grid.append(...results.map((p) => cards.get(p.id)));
    }

    // ---- Filters ----
    const LIMIT = { place: 6, tag: 12 }; // the rest are behind "Show all"
    const expanded = new Set();
    const closed = new Set(['media', 'credibility']);

    function row(kind, v, nested) {
      const count = last.counts[kind].get(v) || 0;
      const on = last.filters[kind].has(v);
      return `<label class="search-option${nested ? ' search-option--nested' : ''}"><input type="checkbox" data-kind="${kind}" value="${escape(v)}"${on ? ' checked' : ''}${!count && !on ? ' disabled' : ''}><span>${escape(engine.label(kind, v))}</span><span class="search-option__count">${count}</span></label>`;
    }
    function rows(kind) {
      const count = (v) => last.counts[kind].get(v) || 0;
      const on = (v) => last.filters[kind].has(v);
      const byCount = (a, b) => count(b) - count(a) || a.localeCompare(b);
      let list = engine.values[kind];
      let more = '';
      if (kind === 'place') list = [...new Set(engine.photos.map((p) => p.country).filter(Boolean))].sort(byCount);
      if (LIMIT[kind] && list.length > LIMIT[kind]) {
        const all = expanded.has(kind);
        const total = list.length;
        // Shown in full, tags read best from A to Z; cut short, the most frequent come first.
        list = all ? list : [...list].sort(byCount).filter((v, i) => on(v) || (i < LIMIT[kind] && count(v)));
        more = `<button class="search-more" type="button" data-more="${kind}">${all ? 'Show fewer' : `Show all ${total} ${kind === 'tag' ? 'tags, A to Z' : 'places'}`}</button>`;
      }
      if (kind !== 'place') return list.map((v) => row(kind, v)).join('') + more;
      // A chosen country opens onto the places inside it.
      return list.map((country) => {
        const inside = [...new Set(engine.photos.filter((p) => p.country === country).flatMap((p) => engine.placeOf(p)))].filter((v) => v !== country);
        const open = on(country) || inside.some(on);
        return row(kind, country) + (open ? inside.sort((a, b) => a.localeCompare(b)).filter((v) => count(v) || on(v)).map((v) => row(kind, v, true)).join('') : '');
      }).join('') + more;
    }
    function renderFilters() {
      const focused = document.activeElement;
      const back = body.contains(focused) && (focused.dataset.kind
        ? `input[data-kind="${focused.dataset.kind}"][value="${CSS.escape(focused.value)}"]`
        : focused.dataset.more && `[data-more="${focused.dataset.more}"]`);
      const top = [body.scrollTop, panel.scrollTop];
      body.innerHTML = KINDS.filter((k) => engine.values[k].length > 1).map((k) =>
        `<details class="filter-group" data-group="${k}"${closed.has(k) && !last.filters[k].size ? '' : ' open'}><summary class="filter-group__label">${k === 'tag' ? 'Tags' : KIND_LABEL[k]}</summary>${rows(k)}</details>`).join('');
      [body.scrollTop, panel.scrollTop] = top;
      if (back) body.querySelector(back)?.focus({ preventScroll: true });
    }
    body.addEventListener('click', (e) => {
      const more = e.target.closest('[data-more]');
      if (more) {
        const kind = more.dataset.more;
        if (!expanded.delete(kind)) expanded.add(kind);
        renderFilters();
      }
      const summary = e.target.closest('summary');
      if (summary) { // runs before the browser opens or closes the group
        const group = summary.parentElement;
        closed[group.open ? 'add' : 'delete'](group.dataset.group);
      }
    });
    body.addEventListener('change', (e) => {
      const { kind } = e.target.dataset;
      if (e.target.checked) state.picked[kind].add(e.target.value);
      else drop(kind, e.target.value);
      update();
    });

    // Takes a filter off, whether it was picked in the panel or typed.
    function drop(kind, v) {
      state.picked[kind].delete(v);
      last.found.filter((m) => m.kind === kind && m.values.includes(v)).reverse()
        .forEach((m) => { state.q = cut(state.q, m.start, m.end); });
    }
    function clearAll() {
      Object.assign(state, emptyState(), { sort: state.sort });
      update();
    }
    page.querySelectorAll('[data-clear]').forEach((b) => b.addEventListener('click', clearAll));

    // ---- Chips: the filters in use, then the ones on offer ----
    let offers = [];
    function renderChips() {
      offers = suggestions();
      const inUse = KINDS.flatMap((k) => [...last.filters[k]].map((v) => {
        const typed = last.found.find((m) => m.kind === k && m.values.includes(v));
        const name = escape(engine.label(k, v));
        return `<span class="search-chip"><small>${KIND_LABEL[k]}</small>${typed && !state.picked[k].has(v)
          ? `<button class="search-chip__word" type="button" data-word="${escape(typed.phrase)}" title="Search “${escape(typed.phrase)}” as a word instead">${name}</button>` : name
        }<button type="button" data-kind="${k}" data-value="${escape(v)}" aria-label="Remove ${name}">&times;</button></span>`;
      }));
      const onOffer = offers.map((o, i) => `<button class="tag" type="button" data-offer="${i}">Filter by ${KIND_LABEL[o.kind].toLowerCase()}: ${escape(engine.label(o.kind, o.value))}</button>`);
      if (inUse.length > 1) inUse.push('<button class="search-more" type="button" data-all>Clear all</button>');
      chips.innerHTML = [...inUse, ...onOffer].join('');
      chips.hidden = !chips.innerHTML;
    }
    chips.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      if (button.dataset.offer) take(offers[Number(button.dataset.offer)]);
      else if (button.dataset.word) state.keep.add(button.dataset.word);
      else if ('all' in button.dataset) return clearAll();
      else drop(button.dataset.kind, button.dataset.value);
      update();
      input.focus({ preventScroll: true });
    });

    // A typed "and" between two places can only mean "either", since a photo has one.
    function renderNote() {
      const kinds = new Set();
      last.found.forEach((m, i) => {
        const before = last.found[i - 1];
        if (!before || before.kind !== m.kind || last.chosen[m.kind].size < 2 || !['place', 'period'].includes(m.kind)) return;
        const between = norm(state.q.slice(before.end, m.start)).split(' ');
        if (between.includes('and') && between.every((w) => STOP.has(w))) kinds.add(m.kind);
      });
      note.textContent = [...kinds].map((k) => `A photo has only one ${k}, so this shows photos from either.`).join(' ');
      note.hidden = !kinds.size;
    }

    renderPage = () => {
      renderCards();
      renderFilters();
      renderChips();
      renderNote();
      status.innerHTML = sentence();
      empty.hidden = last.results.length > 0;
      const n = KINDS.reduce((sum, k) => sum + last.filters[k].size, 0);
      openButton.textContent = n ? `Filters (${n})` : 'Filters';
      done.textContent = last.results.length ? `Show ${plural(last.results.length)}` : 'No photos match';
      sort.show(state.sort);
      // Keeps an open photo's own address (#photo-…) and its place in the history.
      history.replaceState(history.state, '', location.pathname + toQuery() + location.hash);
      page.classList.add('is-ready');
      page.dispatchEvent(new Event('search:results'));
    };

    // ---- Sort menu: a button and a list, with the keys of a normal select ----
    function setUpSort(root) {
      const button = root.querySelector('button');
      const list = root.querySelector('ul');
      const options = [...list.children];
      let active = 0;
      const mark = (i) => {
        active = (i + options.length) % options.length;
        options.forEach((o, n) => o.classList.toggle('is-active', n === active));
        list.setAttribute('aria-activedescendant', options[active].id);
      };
      const open = () => {
        list.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        mark(options.findIndex((o) => o.dataset.value === state.sort));
        list.focus({ preventScroll: true });
      };
      const close = (refocus) => {
        list.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        if (refocus) button.focus({ preventScroll: true });
      };
      const choose = (option) => {
        state.sort = option.dataset.value;
        close(true);
        update();
      };
      button.addEventListener('mousedown', (e) => { if (!list.hidden) e.preventDefault(); }); // let the click close it
      button.addEventListener('click', () => (list.hidden ? open() : close(true)));
      button.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
      });
      list.addEventListener('focusout', () => close(false));
      list.addEventListener('mousemove', (e) => { const o = e.target.closest('li'); if (o) mark(options.indexOf(o)); });
      list.addEventListener('click', (e) => { const o = e.target.closest('li'); if (o) choose(o); });
      list.addEventListener('keydown', (e) => {
        const act = {
          ArrowDown: () => mark(active + 1), ArrowUp: () => mark(active - 1),
          Home: () => mark(0), End: () => mark(options.length - 1),
          Enter: () => choose(options[active]), ' ': () => choose(options[active]),
          Escape: () => close(true),
        }[e.key];
        if (!act) return;
        e.preventDefault();
        act();
      });
      return {
        show(value) {
          options.forEach((o) => {
            const on = o.dataset.value === value;
            o.setAttribute('aria-selected', String(on));
            if (on) button.textContent = o.textContent;
          });
        },
      };
    }

    // ---- Filters on a phone: a full-screen sheet ----
    function setSheet(open) {
      document.body.classList.toggle('filters-open', open);
      openButton.setAttribute('aria-expanded', String(open));
      if (open) {
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.querySelector('.search-filters__close').focus();
      } else {
        panel.removeAttribute('role');
        panel.removeAttribute('aria-modal');
      }
    }
    const closeSheet = () => { setSheet(false); openButton.focus(); };
    openButton.addEventListener('click', () => setSheet(true));
    done.addEventListener('click', closeSheet);
    panel.querySelector('.search-filters__close').addEventListener('click', closeSheet);
    panel.addEventListener('keydown', (e) => {
      if (!document.body.classList.contains('filters-open')) return;
      if (e.key === 'Escape') return closeSheet();
      if (e.key !== 'Tab') return;
      const stops = [...panel.querySelectorAll('button, summary, input:not(:disabled)')].filter((el) => el.offsetParent);
      const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement !== edge) return;
      e.preventDefault();
      (e.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
    });
    narrow.addEventListener('change', () => { if (!narrow.matches) setSheet(false); });

    form.addEventListener('submit', (e) => { e.preventDefault(); log?.settle(); if (narrow.matches) input.blur(); });

    load().then(() => {
      fromQuery();
      fillCards();
      update();
    }, () => {
      page.classList.add('is-ready', 'is-broken');
      status.textContent = 'The search did not load. Reload the page to try again.';
      log?.broken(new URLSearchParams(location.search).get('q') || '');
    });
  }
})();
