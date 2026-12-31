// The archive search itself: understanding the words, matching and ranking. No page code here;
// search.js uses it for the home page's search bar and for the results page.
//
// Places, periods, categories and Homeland/Diaspora typed in the search act as filters
// ("masks from adygea 20th century"). Everything else is looked up in titles, tags, places,
// categories and descriptions. The data is /search.json, written by build.js.
(function (root) {
  const KINDS = ['category', 'collection', 'place', 'period', 'tag', 'media', 'credibility'];
  const STOP = new Set(('from in of the a an at with and on for by to photos photo photographs photograph pictures picture ' +
    'images image show me all any about century centuries').split(' '));
  const COLLECTIONS = { homeland: 'Homeland', diaspora: 'Diaspora' };
  const WEIGHTS = { title: 3, tags: 2, place: 2, category: 1, media: 1, description: 1 };

  const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const norm = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const words = (s) => norm(s).split(' ').filter(Boolean);

  // A light English stemmer: dance, dances, dancing and dancers all become "danc".
  // It runs on the photos and on the query alike, so the two always agree.
  const IRREGULAR = { women: 'woman', men: 'man', children: 'child' };
  function stem(w) {
    if (IRREGULAR[w]) return IRREGULAR[w];
    if (w.length <= 3 || !/^[a-z]+$/.test(w)) return w;
    if (/ies$/.test(w) && w.length > 4) w = w.slice(0, -3) + 'y';
    else if (/(sses|ches|shes|xes|zes)$/.test(w)) w = w.slice(0, -2);
    else if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
    if (/ing$/.test(w) && w.length > 5 && /[aeiouy]/.test(w.slice(0, -3))) w = w.slice(0, -3);
    else if (/ed$/.test(w) && w.length > 4 && /[aeiouy]/.test(w.slice(0, -2))) w = w.slice(0, -2);
    else if (/er$/.test(w) && w.length > 5) w = w.slice(0, -2);
    if (/(bb|dd|gg|mm|nn|pp|rr|tt)$/.test(w)) w = w.slice(0, -1);
    if (/e$/.test(w) && w.length > 3) w = w.slice(0, -1);
    return w;
  }

  // Number of single-letter changes between two words, or 9 when it is more than `max`.
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return 9;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      if (Math.min(...row) > max) return 9;
      prev = row;
    }
    return prev[b.length] <= max ? prev[b.length] : 9;
  }

  // Periods as the sheet writes them: "19th", "11 th", "3500 B.C".
  const periodNumber = (y) => (/b\.?\s*c/i.test(y) ? -parseInt(y, 10) / 100 : parseInt(y, 10));
  const periodLabel = (y) => (/b\.?\s*c/i.test(y) ? `${parseInt(y, 10)} BC` : `${y.replace(/\s+/g, '')} century`);

  function create(data) {
    const photos = data.photos;
    const variant = new Map(); // other spelling -> usual spelling, word by word
    for (const [usual, ...others] of data.variants) {
      const to = words(usual);
      for (const other of others) {
        const from = words(other);
        if (from.length === to.length) from.forEach((w, i) => { if (w !== to[i]) variant.set(w, to[i]); });
      }
    }
    const term = (w) => {
      const n = fold(w);
      return !n || STOP.has(n) ? null : stem(variant.get(n) || n);
    };

    // ---- Index: term -> photo id -> weight ----
    const placeOf = (p) => [p.sublocality, p.locality, p.region, p.country].filter(Boolean);
    const index = new Map();
    const spelled = new Map(); // word as written -> its term, so a half-typed "ridin" already finds "riding"
    for (const p of photos) {
      const fields = {
        title: p.title, tags: p.tags.join(' '), place: placeOf(p).join(' '),
        category: p.categories.join(' '), media: p.media, description: p.description,
      };
      for (const [field, text] of Object.entries(fields)) {
        for (const w of new Set(words(text || ''))) {
          const t = term(w);
          if (!t) continue;
          spelled.set(w, t);
          if (!index.has(t)) index.set(t, new Map());
          const hits = index.get(t);
          hits.set(p.id, (hits.get(p.id) || 0) + WEIGHTS[field]);
        }
      }
    }
    const terms = [...index.keys()];

    // One typed word: its exact term, terms it begins, and near misses only when nothing else matches.
    function lookupWord(w) {
      const t = term(w);
      if (!t) return null;
      const found = new Map();
      const matched = new Set();
      const add = (other, factor) => {
        matched.add(other);
        index.get(other).forEach((weight, id) => found.set(id, Math.max(found.get(id) || 0, weight * factor)));
      };
      if (index.has(t)) add(t, 1);
      if (t.length >= 2) {
        const begun = new Set(terms.filter((o) => o.startsWith(t)));
        spelled.forEach((o, written) => { if (written.startsWith(w)) begun.add(o); });
        begun.delete(t);
        begun.forEach((o) => add(o, 0.5));
      }
      if (!found.size && t.length >= 5) {
        const max = t.length >= 8 ? 2 : 1;
        terms.forEach((o) => { if (o[0] === t[0] && distance(t, o, max) <= max) add(o, 0.25); });
      }
      return { found, matched };
    }

    // ---- Filter values and the words that name them ----
    const values = {
      category: data.categories.filter((c) => photos.some((p) => p.categories.includes(c))),
      collection: Object.keys(COLLECTIONS),
      place: [...new Set(photos.flatMap(placeOf))],
      period: [...new Set(photos.map((p) => p.year).filter(Boolean))].sort((a, b) => periodNumber(a) - periodNumber(b)),
      tag: [...new Set(photos.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b)),
      media: [...new Set(photos.map((p) => p.media).filter(Boolean))],
      credibility: data.credibility.filter((c) => photos.some((p) => p.credibility === c)),
    };
    const label = (kind, v) => (kind === 'period' ? periodLabel(v) : kind === 'collection' ? COLLECTIONS[v] : v);

    const alias = new Map();
    const addAlias = (text, kind, list) => {
      const k = norm(text);
      if (k && !STOP.has(k) && !alias.has(k)) alias.set(k, { kind, values: [].concat(list) });
    };
    values.collection.forEach((c) => addAlias(c, 'collection', c));
    values.category.forEach((c) => { addAlias(c, 'category', c); addAlias(c.replace('&', 'and'), 'category', c); });
    values.period.forEach((y) => {
      addAlias(periodLabel(y), 'period', y);
      const n = periodNumber(y);
      if (n > 0) [y.replace(/\s+/g, ''), `${y.replace(/\s+/g, '')} c`, `${n - 1}00s`].forEach((a) => addAlias(a, 'period', y));
    });
    const ancient = values.period.filter((y) => periodNumber(y) < 0);
    if (ancient.length) ['ancient', 'bc', 'prehistoric'].forEach((a) => addAlias(a, 'period', ancient));
    values.place.forEach((v) => {
      addAlias(v, 'place', v);
      addAlias(v.replace(/ District$| Oblast$| \(.*\)$/, ''), 'place', v);
      (data.places[v] || []).forEach((a) => addAlias(a, 'place', v));
      data.variants.filter((g) => norm(g[0]) === norm(v)).forEach((g) => g.slice(1).forEach((a) => addAlias(a, 'place', v)));
    });
    const tagWords = values.tag.map((tag) => ({
      tag,
      names: [tag, ...(data.tagAliases[tag] || [])]
        .map((n) => words(n).filter((w) => term(w)).map((w) => ({ written: w, term: term(w) }))).filter((n) => n.length),
    }));
    const categoryWords = values.category.map((c) => ({ category: c, words: words(c).map(term).filter(Boolean) }));

    // Finds the phrases that name a filter; the longest wins. `keep` holds phrases the visitor wants as plain words.
    function detect(text, keep) {
      const tokens = [...text.matchAll(/\S+/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, n: norm(m[0]) }));
      const found = [];
      for (let i = 0; i < tokens.length; i++) {
        if (!tokens[i].n) continue;
        for (let len = Math.min(6, tokens.length - i); len >= 1; len--) {
          const part = tokens.slice(i, i + len);
          if (!part[len - 1].n) continue;
          const phrase = part.map((t) => t.n).filter(Boolean).join(' ');
          const entry = keep.has(phrase) ? null : alias.get(phrase);
          if (!entry) continue;
          found.push({ start: part[0].start, end: part[len - 1].end, phrase, kind: entry.kind, values: entry.values });
          i += len - 1;
          break;
        }
      }
      return { tokens, found };
    }

    const placeSets = new Map(values.place.map((v) => [v, new Set(photos.filter((p) => placeOf(p).includes(v)).map((p) => p.id))]));
    // "Sochi, Russia" means Sochi: a place that contains another chosen place is dropped.
    function narrowest(places) {
      const list = [...places];
      return new Set(list.filter((v) => !list.some((o) => o !== v && placeSets.get(o).size < placeSets.get(v).size &&
        [...placeSets.get(o)].every((id) => placeSets.get(v).has(id)))));
    }

    const has = {
      category: (p, set) => p.categories.some((c) => set.has(c)),
      collection: (p, set) => set.has(p.collection),
      place: (p, set) => placeOf(p).some((v) => set.has(v)),
      period: (p, set) => set.has(p.year),
      tag: (p, set) => [...set].every((t) => p.tags.includes(t)), // tags add up; the other kinds mean "either"
      media: (p, set) => set.has(p.media),
      credibility: (p, set) => set.has(p.credibility),
    };

    // state: { q, picked: { kind: Set }, keep: Set, sort }
    function run(state) {
      const { tokens, found } = detect(state.q, state.keep);
      const filters = Object.fromEntries(KINDS.map((k) => [k, new Set(state.picked[k])]));
      found.forEach((m) => m.values.forEach((v) => filters[m.kind].add(v)));
      const chosen = { ...filters, place: narrowest(filters.place) };

      // The words left over. "or" splits them into alternatives; inside each, every word must match.
      const inFilter = (t) => found.some((m) => t.start >= m.start && t.end <= m.end);
      const groups = [[]];
      tokens.filter((t) => t.n && !inFilter(t)).forEach((t) => {
        if (t.n === 'or') groups.push([]);
        else t.n.split(' ').forEach((w) => { if (!STOP.has(w)) groups[groups.length - 1].push(w); });
      });
      const queries = groups.filter((g) => g.length);

      let hits = photos.map((p) => ({ p, score: 0 }));
      const matched = new Set();
      if (queries.length) {
        const scores = new Map();
        queries.forEach((group) => {
          const looked = group.map(lookupWord).filter(Boolean);
          looked.forEach((l) => l.matched.forEach((t) => matched.add(t)));
          photos.forEach((p) => {
            if (looked.length && looked.every((l) => l.found.has(p.id))) {
              const score = looked.reduce((sum, l) => sum + l.found.get(p.id), 0);
              scores.set(p.id, Math.max(scores.get(p.id) || 0, score));
            }
          });
        });
        hits = photos.filter((p) => scores.has(p.id)).map((p) => ({ p, score: scores.get(p.id) }));
      }

      const passes = (p, skip) => KINDS.every((k) => k === skip || !chosen[k].size || has[k](p, chosen[k]));
      const dated = (p, last) => (p.year ? periodNumber(p.year) : last);
      const order = {
        best: (a, b) => b.score - a.score,
        oldest: (a, b) => dated(a.p, 999) - dated(b.p, 999) || b.score - a.score,
        newest: (a, b) => dated(b.p, -999) - dated(a.p, -999) || b.score - a.score,
        title: (a, b) => a.p.title.localeCompare(b.p.title),
      }[state.sort] || (() => 0);
      const results = hits.filter((h) => passes(h.p)).sort((a, b) => order(a, b) || a.p.id - b.p.id).map((h) => h.p);

      // How many photos each filter value would leave. A tag narrows what is there; the others are alternatives.
      const counts = Object.fromEntries(KINDS.map((k) => [k, new Map()]));
      const valuesOf = {
        category: (p) => p.categories, collection: (p) => [p.collection], place: placeOf, period: (p) => [p.year],
        tag: (p) => p.tags, media: (p) => [p.media], credibility: (p) => [p.credibility],
      };
      KINDS.forEach((k) => hits.forEach(({ p }) => {
        if (!passes(p, k === 'tag' ? null : k)) return;
        new Set(valuesOf[k](p)).forEach((v) => v && counts[k].set(v, (counts[k].get(v) || 0) + 1));
      }));

      return { results, filters, chosen, found, tokens, matched, counts, text: queries.map((g) => g.join(' ')).join(' or ') };
    }

    // Filters the words being typed could become: the end of a place or period, a tag, a category.
    // They are only offered. Taking one replaces the words with the filter.
    function suggest(state, found, tokens, limit = 3) {
      const out = [];
      const free = tokens.filter((t) => t.n && !STOP.has(t.n) && t.n !== 'or' && !found.some((m) => t.start >= m.start && t.end <= m.end));
      const last = free[free.length - 1];
      const typing = last && last.end === state.q.length ? last : null;
      const offer = (kind, v, start, end) => {
        if (!state.picked[kind].has(v) && !out.some((o) => o.kind === kind && o.value === v)) out.push({ kind, value: v, start, end });
      };
      if (typing && typing.n.length >= 3) {
        for (const [k, e] of alias) {
          if (k.startsWith(typing.n) && k !== typing.n && e.values.length === 1) offer(e.kind, e.values[0], typing.start, typing.end);
          if (out.length >= 2) break;
        }
      }
      const typed = free.map((t) => ({ t, w: term(t.n) }));
      const fits = (w) => typed.find((x) => x.w === w.term || (x.t === typing && x.t.n.length >= 3 && w.written.startsWith(x.t.n)));
      const tags = [];
      tagWords.forEach(({ tag, names }) => {
        let best = null;
        names.forEach((name, i) => {
          const used = name.map(fits);
          if (used.some((u) => !u)) return;
          const rank = name.length * 2 + (i === 0 ? 1 : 0) + (used.every((u, j) => u.w === name[j].term) ? 1 : 0);
          if (!best || rank > best.rank) best = { rank, used };
        });
        if (best) tags.push({ tag, ...best });
      });
      tags.sort((a, b) => b.rank - a.rank).forEach(({ tag, used }) =>
        offer('tag', tag, Math.min(...used.map((u) => u.t.start)), Math.max(...used.map((u) => u.t.end))));
      categoryWords.forEach(({ category, words: list }) => {
        const used = list.flatMap((w) => typed.filter((x) => x.w === w));
        if (used.length) offer('category', category, used[0].t.start, used[0].t.end);
      });
      return out.slice(0, limit);
    }

    return { photos, values, run, suggest, label, term, placeOf };
  }

  // Takes words out of the query, with a linking word just before them ("from syria").
  function cut(q, start, end) {
    const before = q.slice(0, start);
    const link = before.match(/(\S+)\s+$/);
    const from = link && STOP.has(norm(link[1])) ? before.length - link[0].length : start;
    return `${q.slice(0, from)} ${q.slice(end)}`.replace(/\s{2,}/g, ' ').trim();
  }

  const emptyState = () => ({ q: '', picked: Object.fromEntries(KINDS.map((k) => [k, new Set()])), keep: new Set(), sort: 'best' });

  root.TxydeSearch = { create, cut, emptyState, KINDS, STOP, norm };
})(typeof window === 'undefined' ? globalThis : window);
