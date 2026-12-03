// Tel Aviv Street Stories: page logic.
// One page object, App.page, owns the data, the walk and the rendering.
import { STORIES, LINES } from './data.js';
// The page's buttons call the same methods that the assistant's site actions call.

const MAX_WALK = 10;
const STORY_TEXT_LIMIT = 4500;

/** Great-circle distance in km. */
const km = (a, b) => {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

const norm = (t) =>
  String(t || '')
    .toLowerCase()
    .replace(/[֑-ׇ]/g, '') // Hebrew vowel points
    .replace(/["'״׳`]/g, '')
    .replace(/[-_]/g, ' ')
    .trim();

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const k of kids) if (k !== null && k !== undefined) n.append(k);
  return n;
};

export class App {
  /** The single page object. Set by App.start(). */
  static page = null;

  constructor(stories, lines) {
    this.stories = stories;
    this.lines = lines;
    this.byId = new Map(stories.map((s) => [s.id, s]));
    this.walk = [];
    this.version = 0;
    this.query = '';
    this.lineFilter = null;
    this.openId = null;
    this.openPart = 1;
    this.textCache = new Map();
  }

  /** Create the page object, attach it to the page if there is one, and keep it in App.page. */
  static start(doc = typeof document === 'undefined' ? null : document) {
    const page = new App(STORIES, LINES);
    page.base = new URL('../', import.meta.url).href;
    page.doc = doc;
    if (doc && doc.querySelector('#stories')) page.mount();
    return page;
  }

  // ---------- reads ----------

  storyIds() {
    return this.stories.map((s) => s.id);
  }

  lineName(id) {
    const l = this.lines.find((x) => x.id === id);
    return l ? l.name : null;
  }

  brief(s, extra = {}) {
    return {
      id: s.id,
      name: s.name,
      years: s.years || null,
      street: s.street || null,
      line: s.line === null || s.line === undefined ? null : this.lineName(s.line),
      hasText: s.parts > 0,
      hasVideo: s.videos.length > 0,
      ...extra,
    };
  }

  /** Search people and streets by name, street or summary words, optionally in one walking line. */
  search(query = '', line = null, limit = 12) {
    const q = norm(query);
    const words = q.split(/\s+/).filter(Boolean);
    let list = this.stories;
    if (line !== null && line !== undefined) {
      const l = this.lines.find((x) => x.id === line || norm(x.name) === norm(line));
      if (!l) return { ok: false, reason: `No walking line named "${line}". Lines: ${this.lines.map((x) => x.name).join(', ')}.` };
      list = l.stops.map((id) => this.byId.get(id));
    }
    const scored = list
      .map((s) => {
        if (!words.length) return [s, 1];
        const name = norm(s.name);
        const street = norm(s.street);
        const summary = norm(s.summary);
        let score = 0;
        for (const w of words) {
          if (name.includes(w)) score += 3;
          if (street.includes(w)) score += 2;
          if (summary.includes(w)) score += 1;
        }
        return [s, score];
      })
      .filter(([, sc]) => sc > 0)
      .sort((a, b) => b[1] - a[1]);
    return {
      ok: true,
      total: scored.length,
      results: scored.slice(0, limit).map(([s]) => this.brief(s, { summary: s.summary.slice(0, 220) })),
    };
  }

  /** Full facts for one story, without the long text. */
  storyFacts(id) {
    const s = this.byId.get(id);
    if (!s) return { ok: false, reason: `Unknown story id ${id}.` };
    return {
      ok: true,
      ...this.brief(s),
      summary: s.summary,
      location: s.lat ? { lat: s.lat, lng: s.lng, mapUrl: `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}` } : null,
      videos: s.videos.map((v) => `https://www.youtube.com/watch?v=${v}`),
      textParts: s.parts,
      connectedTo: s.connections.map((c) => ({ id: c, name: this.byId.get(c)?.name })),
      source: s.source,
      inWalk: this.walk.includes(id),
    };
  }

  /** One part of a story's full article (Hebrew). */
  async readStory(id, part = 1) {
    const facts = this.storyFacts(id);
    if (!facts.ok) return facts;
    const s = this.byId.get(id);
    if (!s.parts) {
      return { ...facts, part: 0, text: null, note: 'This story has no written article on tlvstreets.com, only the summary and any videos.' };
    }
    if (part < 1 || part > s.parts) return { ok: false, reason: `Part must be between 1 and ${s.parts}.` };
    const now = Date.now();
    this.readLog = (this.readLog || []).filter((t) => now - t < 120000);
    if (this.readLog.length >= 3) {
      return { ok: false, reason: 'Reading limit reached for this answer. Answer now from the parts you already read, and offer to read more if the visitor asks.' };
    }
    this.readLog.push(now);
    let doc = this.textCache.get(id);
    if (!doc) {
      doc = await fetch(new URL(`data/story/${id}.json`, this.base)).then((r) => r.json());
      this.textCache.set(id, doc);
    }
    return { ...facts, part, text: doc.parts[part - 1].slice(0, STORY_TEXT_LIMIT), morePartsAfterThis: s.parts - part };
  }

  /** Stories near a story or a point, closest first. */
  nearby({ id = null, lat = null, lng = null, radiusKm = 1, limit = 8 } = {}) {
    let origin = null;
    if (id) {
      const s = this.byId.get(id);
      if (!s) return { ok: false, reason: `Unknown story id ${id}.` };
      if (!s.lat) return { ok: false, reason: `${s.name} has no location on the map.` };
      origin = { lat: s.lat, lng: s.lng };
    } else if (lat !== null && lng !== null) {
      origin = { lat, lng };
    } else {
      return { ok: false, reason: 'Give a story id or a lat and lng.' };
    }
    const res = this.stories
      .filter((s) => s.lat && s.id !== id)
      .map((s) => [s, km(origin, s)])
      .filter(([, d]) => d <= radiusKm)
      .sort((a, b) => a[1] - b[1])
      .slice(0, limit)
      .map(([s, d]) => this.brief(s, { distanceKm: Math.round(d * 100) / 100 }));
    return { ok: true, radiusKm, results: res };
  }

  listLines() {
    return this.lines.map((l) => ({
      id: l.id,
      name: l.name,
      stops: l.stops.map((id) => ({ id, name: this.byId.get(id).name })),
    }));
  }

  /** Walk stops in walking order (nearest neighbour from the first added stop). */
  orderedWalk() {
    const pts = this.walk.map((id) => this.byId.get(id));
    const located = pts.filter((s) => s.lat);
    const unlocated = pts.filter((s) => !s.lat);
    if (located.length < 2) return [...located, ...unlocated];
    const left = located.slice(1);
    const route = [located[0]];
    while (left.length) {
      const last = route[route.length - 1];
      left.sort((a, b) => km(last, a) - km(last, b));
      route.push(left.shift());
    }
    return [...route, ...unlocated];
  }

  walkSummary() {
    const order = this.orderedWalk();
    const located = order.filter((s) => s.lat);
    let dist = 0;
    for (let i = 1; i < located.length; i++) dist += km(located[i - 1], located[i]);
    let directions = null;
    if (located.length >= 2) {
      const p = (s) => `${s.lat},${s.lng}`;
      const mid = located.slice(1, -1).map(p).join('|');
      directions =
        `https://www.google.com/maps/dir/?api=1&travelmode=walking&origin=${p(located[0])}&destination=${p(located[located.length - 1])}` +
        (mid ? `&waypoints=${encodeURIComponent(mid)}` : '');
    }
    return {
      version: this.version,
      stops: order.map((s, i) => ({ order: i + 1, id: s.id, name: s.name, street: s.street || null, located: !!s.lat })),
      distanceKm: Math.round(dist * 10) / 10,
      walkingMinutes: Math.round((dist / 4.5) * 60),
      directionsUrl: directions,
      maxStops: MAX_WALK,
    };
  }

  getState() {
    return {
      site: 'Tel Aviv Street Stories',
      about:
        'Who are Tel Aviv streets named after? 103 people, from tlvstreets.com. Stories are written in Hebrew. 8 walking lines group nearby stories.',
      storyCount: this.stories.length,
      lines: this.lines.map((l) => ({ id: l.id, name: l.name, stops: l.stops.length })),
      walk: this.walkSummary(),
      openStory: this.openId ? { id: this.openId, name: this.byId.get(this.openId).name } : null,
    };
  }

  // ---------- writes (all reversible on the page) ----------

  checkIds(ids) {
    const bad = ids.filter((id) => !this.byId.has(id));
    return bad.length ? { ok: false, reason: `Unknown story id: ${bad.join(', ')}.`, field: 'ids' } : null;
  }

  addToWalk(ids) {
    const refused = this.checkIds(ids);
    if (refused) return refused;
    const fresh = ids.filter((id, i) => !this.walk.includes(id) && ids.indexOf(id) === i);
    if (this.walk.length + fresh.length > MAX_WALK) {
      return { ok: false, reason: `A walk holds at most ${MAX_WALK} stops; it has ${this.walk.length}. Remove some first.`, field: 'ids' };
    }
    if (!fresh.length) return { ok: true, note: 'Already in the walk.', walk: this.walkSummary() };
    this.walk.push(...fresh);
    this.version++;
    this.render();
    return { ok: true, added: fresh.map((id) => this.byId.get(id).name), walk: this.walkSummary() };
  }

  removeFromWalk(ids) {
    const refused = this.checkIds(ids);
    if (refused) return refused;
    const before = this.walk.length;
    this.walk = this.walk.filter((id) => !ids.includes(id));
    if (this.walk.length === before) return { ok: false, reason: 'None of those stops are in the walk.', field: 'ids' };
    this.version++;
    this.render();
    return { ok: true, walk: this.walkSummary() };
  }

  clearWalk() {
    this.walk = [];
    this.version++;
    this.render();
    return { ok: true, walk: this.walkSummary() };
  }

  useLine(lineId) {
    const l = this.lines.find((x) => x.id === lineId);
    if (!l) return { ok: false, reason: `Unknown line ${lineId}.`, field: 'line' };
    this.walk = l.stops.slice(0, MAX_WALK);
    this.version++;
    this.render();
    return { ok: true, note: l.stops.length > MAX_WALK ? `Used the first ${MAX_WALK} of ${l.stops.length} stops.` : undefined, walk: this.walkSummary() };
  }

  async openStory(id, part = 1) {
    const r = await this.readStory(id, part);
    if (!r.ok) return r;
    this.openId = id;
    this.openPart = r.part;
    this.render();
    this.renderStory(r);
    return { ok: true, opened: r.name, part: r.part, textParts: r.textParts };
  }

  closeStory() {
    this.openId = null;
    this.render();
  }

  // ---------- rendering ----------

  mount() {
    const search = document.querySelector('#search');
    search.addEventListener('input', () => {
      this.query = search.value;
      this.renderList();
    });
    document.querySelector('#clear-walk').addEventListener('click', () => this.clearWalk());
    document.querySelector('#story-close').addEventListener('click', () => this.closeStory());
    this.render();
  }

  render() {
    if (typeof document === 'undefined' || !document.querySelector('#stories')) return;
    this.renderLines();
    this.renderList();
    this.renderWalk();
    this.renderMap();
    const panel = document.querySelector('#story');
    if (panel) panel.hidden = !this.openId;
  }

  renderLines() {
    const box = document.querySelector('#lines');
    box.replaceChildren(
      el('button', { class: `chip ${this.lineFilter === null ? 'on' : ''}`, onclick: () => ((this.lineFilter = null), this.render()) }, 'All 103'),
      ...this.lines.map((l) =>
        el(
          'button',
          {
            class: `chip ${this.lineFilter === l.id ? 'on' : ''}`,
            style: `--c:${l.color}`,
            onclick: () => ((this.lineFilter = this.lineFilter === l.id ? null : l.id), this.render()),
          },
          el('span', { class: 'dot' }),
          `${l.name} line · ${l.stops.length}`
        )
      )
    );
    const use = document.querySelector('#use-line');
    if (use) {
      use.hidden = this.lineFilter === null;
      use.onclick = () => this.useLine(this.lineFilter);
    }
  }

  renderList() {
    const box = document.querySelector('#stories');
    const r = this.query.trim() || this.lineFilter !== null ? this.search(this.query, this.lineFilter, 200) : { results: this.stories.map((s) => this.brief(s)) };
    const items = (r.results || []).map((b) => {
      const s = this.byId.get(b.id);
      const line = this.lines.find((l) => l.id === s.line);
      const inWalk = this.walk.includes(s.id);
      return el(
        'article',
        { class: 'card', style: line ? `--c:${line.color}` : '' },
        el('button', { class: 'card-open', onclick: () => this.openStory(s.id), 'aria-label': `Read ${s.name}` },
          el('div', { class: 'cover', style: s.cover ? `background-image:url("${s.cover}")` : '' }),
          el('div', { class: 'card-body' },
            el('h3', { dir: 'rtl', text: s.name }),
            el('p', { class: 'meta' }, [s.years, s.street ? `Street: ${s.street}` : null].filter(Boolean).join(' · ') || ' '))),
        el('button', { class: `btn small ${inWalk ? '' : 'primary'}`, onclick: () => (inWalk ? this.removeFromWalk([s.id]) : this.addToWalk([s.id])) }, inWalk ? 'Remove from walk' : 'Add to walk')
      );
    });
    box.replaceChildren(...(items.length ? items : [el('p', { class: 'muted', text: 'No stories match.' })]));
    document.querySelector('#count').textContent = `${items.length} ${items.length === 1 ? 'story' : 'stories'}`;
  }

  renderWalk() {
    const w = this.walkSummary();
    const list = document.querySelector('#walk-list');
    list.replaceChildren(
      ...(w.stops.length
        ? w.stops.map((s) => el('li', {}, el('span', { dir: 'rtl', text: s.name }), el('button', { class: 'x', 'aria-label': `Remove ${s.name}`, onclick: () => this.removeFromWalk([s.id]) }, '×')))
        : [el('li', { class: 'muted', text: 'Add stories to plan a walk, or ask the assistant.' })])
    );
    document.querySelector('#walk-meta').textContent = w.stops.length > 1 ? `${w.stops.length} stops · ${w.distanceKm} km · about ${w.walkingMinutes} min walking` : '';
    const dir = document.querySelector('#walk-directions');
    dir.hidden = !w.directionsUrl;
    if (w.directionsUrl) dir.href = w.directionsUrl;
  }

  renderMap() {
    const svg = document.querySelector('#map');
    if (!svg) return;
    const pts = this.stories.filter((s) => s.lat);
    const lat0 = Math.min(...pts.map((s) => s.lat)), lat1 = Math.max(...pts.map((s) => s.lat));
    const lng0 = Math.min(...pts.map((s) => s.lng)), lng1 = Math.max(...pts.map((s) => s.lng));
    const W = 300, H = 400, pad = 14;
    const sx = (lng) => pad + ((lng - lng0) / (lng1 - lng0)) * (W - 2 * pad);
    const sy = (lat) => pad + ((lat1 - lat) / (lat1 - lat0)) * (H - 2 * pad);
    const ns = 'http://www.w3.org/2000/svg';
    const mk = (t, a) => { const n = document.createElementNS(ns, t); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); return n; };
    svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.append(mk('rect', { x: 0, y: 0, width: W, height: H, fill: '#F4F1EA', rx: 12 }));
    // the sea is to the west
    svg.append(mk('rect', { x: 0, y: 0, width: 26, height: H, fill: '#D7ECF5', rx: 12 }));
    const route = this.orderedWalk().filter((s) => s.lat);
    if (route.length > 1) svg.append(mk('polyline', { points: route.map((s) => `${sx(s.lng)},${sy(s.lat)}`).join(' '), fill: 'none', stroke: '#1B1B1B', 'stroke-width': 2.5, 'stroke-dasharray': '6 4' }));
    for (const s of pts) {
      const line = this.lines.find((l) => l.id === s.line);
      const on = this.walk.includes(s.id);
      const c = mk('circle', { cx: sx(s.lng), cy: sy(s.lat), r: on ? 7 : 4.5, fill: line ? line.color : '#888', stroke: on ? '#1B1B1B' : '#fff', 'stroke-width': on ? 2.5 : 1.5, style: 'cursor:pointer' });
      c.append(mk('title', {}));
      c.firstChild.textContent = s.name;
      c.addEventListener('click', () => this.openStory(s.id));
      svg.append(c);
    }
    route.forEach((s, i) => {
      const t = mk('text', { x: sx(s.lng) + 9, y: sy(s.lat) + 4, 'font-size': 12, 'font-weight': 800, fill: '#1B1B1B' });
      t.textContent = String(i + 1);
      svg.append(t);
    });
  }

  renderStory(r) {
    const panel = document.querySelector('#story');
    if (!panel) return;
    panel.hidden = false;
    document.querySelector('#story-title').textContent = r.name;
    document.querySelector('#story-meta').textContent = [r.years, r.street ? `Street: ${r.street}` : null, r.line ? `${r.line} line` : null].filter(Boolean).join(' · ');
    const body = document.querySelector('#story-text');
    body.replaceChildren(...String(r.text || r.summary || '').split(/\n\n+/).map((p) => el('p', { text: p })));
    const links = document.querySelector('#story-links');
    links.replaceChildren(
      el('a', { href: r.source, target: '_blank', rel: 'noopener' }, 'Full story on tlvstreets.com'),
      ...(r.videos || []).map((v, i) => el('a', { href: v, target: '_blank', rel: 'noopener' }, `Video ${i + 1}`)),
      r.morePartsAfterThis > 0 ? el('button', { class: 'btn small', onclick: () => this.openStory(r.id, r.part + 1) }, `Continue (${r.morePartsAfterThis} more)`) : null,
      el('button', { class: `btn small ${r.inWalk ? '' : 'primary'}`, onclick: () => (this.walk.includes(r.id) ? this.removeFromWalk([r.id]) : this.addToWalk([r.id]), this.openStory(r.id, r.part)) }, this.walk.includes(r.id) ? 'Remove from walk' : 'Add to walk')
    );
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

App.page = App.start();
