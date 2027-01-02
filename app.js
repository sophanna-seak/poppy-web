/*
 * Poppy web app. Step W2: child home and player. Step W3: agreement,
 * PIN and the Parent Mode gate.
 *
 * MODES: Child Mode always opens first. Parent Mode needs the PIN.
 * "In Parent Mode" is never saved: a reload, leaving the page or two
 * idle minutes always end in Child Mode.
 *
 * Step W4: the parent's saved list, the API key, Review, Channels, Add,
 * blocked words, the daily check.
 *
 * CORE RULE: a video is hidden unless a parent approved it.
 * The list is in library.js, the rules in rules.js. Child Mode asks only
 * findApproved() / approvedList(). If an id is not found there, the answer
 * is "not approved": it is not shown and not played.
 */
(function () {
  'use strict';

  var R = window.PoppyRules, L = window.PoppyLibrary, Y = window.PoppyApi, S = window.PoppyShelves, T = window.PoppyTime, P = window.PoppyShare;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

  // Line drawings for the parent's screens (no emoji, no picture files). Built as elements, never from text.
  var IC = {
    r: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', c: 'M3 7h18v12H3z M8 3l4 4 4-4', a: 'M12 5v14 M5 12h14',
    w: 'M5.6 5.6l12.8 12.8 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', t: 'M12 7v5l3 2 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', s: 'M4 8h13l-3-3 M20 16H7l3 3',
    l: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z', k: 'M8 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M11 12h9 M17 12v3 M20 12v2', b: 'M12 4v11 M7 11l5 5 5-5 M5 20h14',
    up: 'M12 20V9 M7 13l5-5 5 5 M5 4h14', i: 'M12 11v6 M12 7.5v.5 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', q: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M16 16l4 4',
    u: 'M10 14l4-4 M8 12l-2 2a3 3 0 0 0 4 4l2-2 M16 12l2-2a3 3 0 0 0-4-4l-2 2', dots: 'M6 12h.01 M12 12h.01 M18 12h.01', tag: 'M4 7h16 M7 4v6 M4 12h10 M4 17h14',
    chev: 'M9 6l6 6-6 6', back: 'M15 6l-6 6 6 6', lock: 'M7 11V8a5 5 0 0 1 10 0v3 M5 11h14v9H5z', trash: 'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13', check: 'M5 12l5 5 9-10',
    alert: 'M12 8v5 M12 16.5v.5 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', minus: 'M6 12h12', plus: 'M12 6v12 M6 12h12', del: 'M20 6H9l-6 6 6 6h11z M12 9l5 6 M17 9l-5 6', spin: 'M12 3a9 9 0 1 0 9 9'
  };
  function icon(name, cls) {
    var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', cls ? 'lic ' + cls : 'lic');
    p.setAttribute('d', IC[name] || IC.i); svg.appendChild(p);
    return svg;
  }
  var icHolders = document.querySelectorAll('[data-ic]');
  for (var ih = 0; ih < icHolders.length; ih++) icHolders[ih].appendChild(icon(icHolders[ih].getAttribute('data-ic')));

  // ---- saving. Any failure is reported; nothing is guessed. ----
  var K_AGREED = 'poppy_agreed', K_PIN = 'poppy_pin', K_LOCK = 'poppy_pin_lock';
  var K_LIB = 'poppy_library', K_KEY = 'poppy_api_key', K_SEARCH = 'poppy_search_count', K_TRY = 'poppy_daily_try', K_SHELVES = 'poppy_shelves', K_TIME = 'poppy_time', K_HISTORY = 'poppy_history', K_LOOK = 'poppy_look';
  var K_SHARE = 'poppy_share', K_SHARE_BASE = 'poppy_share_base', K_SHARE_AT = 'poppy_share_at', K_DEVICE = 'poppy_device', K_OTHERS = 'poppy_time_others';
  function readRaw(key) { return localStorage.getItem(key); }
  function write(key, value) { localStorage.setItem(key, value); }
  function storageWorks() {
    try { write('poppy_probe', '1'); var ok = readRaw('poppy_probe') === '1'; localStorage.removeItem('poppy_probe'); return ok; }
    catch (e) { return false; }
  }
  var canSave = storageWorks();
  var canHash = !!(window.crypto && crypto.subtle && crypto.getRandomValues);

  // ---- the parent's saved list. Child Mode asks ONLY findApproved / approvedList. ----
  var library = new L.Library({ read: function () { return readRaw(K_LIB); }, write: function (t) { write(K_LIB, t); } }, Date.now);
  var isVideoId = R.isVideoId;
  /** The video, but only if the rules allow the child to see it. Anything else = null. */
  function findApproved(id) { try { return library.findApproved(id); } catch (e) { return null; } }
  /** Everything the child may see. Any error = nothing. */
  function approvedList() { try { return library.approved(); } catch (e) { return []; } }

  // ---- the look: theme, card look, start page look. Only looks; no rule reads these. ----
  var THEME_NAMES = { GRANITE: 'Granite' }; // one look only since 2026-12-30; an older saved choice reads as Granite
  var CARD_NAMES = { PLAY: 'Play tab', TOY: 'Toy block', PICTURE: 'Picture first' };
  var START_NAMES = { TILES: 'Colour tiles', BEAR: 'Bear says hello', PEEK: 'Peek inside', SHELVES: 'Video shelves', PICK: "Poppy's pick" };
  function pick(names, value, fallback) { return (typeof value === 'string' && Object.prototype.hasOwnProperty.call(names, value)) ? value : fallback; }
  /** Unknown or unreadable = Granite, Play tab, Colour tiles. */
  function readLook() {
    var o = null;
    try { o = JSON.parse(readRaw(K_LOOK) || 'null'); } catch (e) {}
    o = o && typeof o === 'object' ? o : {};
    return { theme: pick(THEME_NAMES, o.theme, 'GRANITE'), card: pick(CARD_NAMES, o.card, 'PLAY'), start: pick(START_NAMES, o.start, 'PICK') };
  }
  var look = readLook();
  function applyLook() {
    window.PoppyTheme.apply(look.theme);
    document.documentElement.setAttribute('data-card', look.card);
  }
  applyLook();

  // The bear. The same shapes and numbers as the app icon (docs/icon-ideas/make-icon.py):
  // a 108-wide drawing. Her colours are fixed; only the disc behind her and her shadow follow the theme.
  var bearCount = 0;
  function bear(asleep) {
    var NS = 'http://www.w3.org/2000/svg', n = ++bearCount, grads = 0;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '17 20 74 74'); svg.setAttribute('aria-hidden', 'true');
    var defs = document.createElementNS(NS, 'defs'); svg.appendChild(defs);
    function node(tag, attrs, parent) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); (parent || svg).appendChild(e); return e; }
    function soft(light, deep, cx, cy, rx, ry) {
      var id = 'bg' + n + '-' + (++grads);
      var g = node('radialGradient', { id: id, gradientUnits: 'userSpaceOnUse', cx: cx - 0.2 * rx, cy: cy - 0.36 * ry, r: 1.5 * Math.max(rx, ry) }, defs);
      node('stop', { offset: '0', 'stop-color': light }, g); node('stop', { offset: '1', 'stop-color': deep }, g);
      return 'url(#' + id + ')';
    }
    function oval(fill, cx, cy, rx, ry, extra, parent) { var a = { cx: cx, cy: cy, rx: rx, ry: ry, fill: fill }; for (var k in (extra || {})) a[k] = extra[k]; return node('ellipse', a, parent); }
    var FUR = ['#C08A5E', '#8A5A3A'], MZ = ['#FFF1DA', '#EBCB9F'], INK = '#3B2118';
    function flower(x, y, p, light, deep) {
      for (var i = 0; i < 5; i++) {
        var a = (-90 + 72 * i) * Math.PI / 180, cx = x + p * 0.78 * Math.cos(a), cy = y + p * 0.78 * Math.sin(a);
        oval(light === deep ? light : soft(light, deep, cx, cy, p * 0.6, p * 0.6), cx, cy, p * 0.6, p * 0.6);
      }
      oval('#F6C445', x, y, p * 0.42, p * 0.42);
    }
    node('circle', { cx: 54, cy: 57, r: 38.5, 'class': 'bear-disc' });
    node('ellipse', { cx: 54, cy: 86, rx: 22, ry: 3.5, 'class': 'bear-shadow' });
    [35, 73].forEach(function (x) { oval(soft(FUR[0], FUR[1], x, 39, 10.5, 10.5), x, 39, 10.5, 10.5); oval(soft(MZ[0], MZ[1], x, 39, 5.5, 5.5), x, 39, 5.5, 5.5); });
    oval(soft(FUR[0], FUR[1], 54, 59, 26, 24), 54, 59, 26, 24);
    oval(soft(MZ[0], MZ[1], 54, 67, 12, 9.5), 54, 67, 12, 9.5);
    if (asleep) {
      [44, 64].forEach(function (x) { node('path', { d: 'M' + (x - 3.6) + ',55.6q3.6,3 7.2,0', fill: 'none', stroke: INK, 'stroke-width': 1.7, 'stroke-linecap': 'round' }); });
    } else {
      var eyes = node('g', { 'class': 'bear-eyes' });
      [44, 64].forEach(function (x) { oval(INK, x, 56, 3.4, 3.4, null, eyes); oval('#FFFFFF', x + 1.2, 54.8, 1.1, 1.1, null, eyes); });
    }
    oval(INK, 54, 63.5, 4, 2.9);
    node('path', { d: 'M49,68.5q2.5,2.8 5,0q2.5,2.8 5,0', fill: 'none', stroke: INK, 'stroke-width': 1.5, 'stroke-linecap': 'round' });
    [37, 71].forEach(function (x) { oval('#FF8FA3', x, 65, 4, 4, { 'fill-opacity': 0.45 }); });
    flower(41, 38, 6, '#FFFFFF', '#FFFFFF'); flower(54, 34, 8, '#F2A9B8', '#D37E91'); flower(67, 38, 6, '#FFFFFF', '#FFFFFF');
    return svg;
  }
  var bearHolders = document.querySelectorAll('[data-bear]');
  for (var bh = 0; bh < bearHolders.length; bh++) bearHolders[bh].appendChild(bear(bearHolders[bh].getAttribute('data-bear') === 'asleep'));

  // ---- daily watch time (Poppy's own rule) and the watch history. Rules are in time.js. ----
  function todayNumber() { var now = Date.now(); return T.dayNumber(now, new Date(now).getTimezoneOffset()); }
  /** { limit, day } for today. Unreadable = no limit, nothing watched. */
  /** What THIS phone counted. Only this is ever written by the counting. */
  function readOwnTime() {
    var o = null;
    try { o = JSON.parse(readRaw(K_TIME) || 'null'); } catch (e) {}
    o = o && typeof o === 'object' ? o : {};
    return { limit: T.cleanLimit(o.limit), day: T.forToday(T.cleanDay(o), todayNumber()) };
  }
  /** What the OTHER phone watched and added today (from the last exchange). Unreadable or another day = nothing. */
  function readOthers(day) {
    try {
      var o = JSON.parse(readRaw(K_OTHERS) || 'null');
      if (o && typeof o === 'object' && o.day === day) return { seconds: T.cleanDay({ usedSeconds: o.seconds }).usedSeconds, extra: T.cleanDay({ extraMinutes: o.extra }).extraMinutes };
    } catch (e) {}
    return { seconds: 0, extra: 0 };
  }
  /** For every decision and every display: this phone's count plus the other phone's. One limit for both. */
  function readTime() {
    var t = readOwnTime(), o = readOthers(t.day.day);
    return { limit: t.limit, day: { day: t.day.day, usedSeconds: t.day.usedSeconds + o.seconds, extraMinutes: Math.min(t.day.extraMinutes + o.extra, 24 * 60) } };
  }
  function writeTime(t) { write(K_TIME, JSON.stringify({ limit: t.limit, day: t.day.day, usedSeconds: t.day.usedSeconds, extraMinutes: t.day.extraMinutes })); }
  /** True when no NEW video may start. */
  function timeIsUpNow() { var t = readTime(); return T.timeIsUp(t.limit, t.day); }
  function readHistory() { try { return T.historyParse(readRaw(K_HISTORY)); } catch (e) { return []; } }
  function writeHistory(list) { try { write(K_HISTORY, JSON.stringify(list)); } catch (e) { /* history must never stop a video */ } }
  /** Old rows and rows of "Made for Kids" videos delete themselves. */
  function tidyHistory() {
    var before = readHistory(), yes = [];
    try { yes = library.kidsYesIds(); } catch (e) {}
    var after = T.historyForget(T.historyPrune(before, Date.now()), yes);
    if (after.length !== before.length) writeHistory(after);
    return after;
  }

  // Counting. Only the CHILD's player counts, and only while it really plays.
  var lastTick = 0, carry = 0, playStart = 0, playSeconds = 0;
  function resetCount() { lastTick = 0; carry = 0; playStart = Date.now(); playSeconds = 0; }
  function countTick(playing) {
    var now = Date.now();
    if (!playing) { lastTick = 0; return; }
    if (lastTick) carry += Math.max(0, Math.min(T.MAX_STEP_SECONDS, (now - lastTick) / 1000));
    lastTick = now;
    if (carry < 1) return;
    var secs = Math.floor(carry); carry -= secs;
    try {
      var t = readOwnTime(); t.day = T.addWatched(t.day, secs); writeTime(t);
      // Time ran out: the playing video may finish, but nothing new can be picked.
      if (timeIsUpNow()) $('more').textContent = '';
      shareTick += secs; if (shareTick >= 300) { shareTick = 0; exchange(); }   // tell the other phone now and then
    } catch (e) {}
    playSeconds += secs;
    // "Made for Kids" videos (and not-looked-up ones) get no history row.
    if (T.mayRecord(library.kidsOf(VID))) writeHistory(T.historyRecord(readHistory(), VID, playStart, playSeconds, now));
  }

  // ---- start page buttons. They only SORT approvedList(); they can never add a video. ----
  function readShelves() { try { return S.parse(readRaw(K_SHELVES)); } catch (e) { return S.defaults(); } }
  var shelfData = readShelves();
  var shelfId = null;   // the button the child opened. Never saved: a fresh page opens on the start page.
  var fromStart = false;   // the playing video was picked on the START PAGE (looks "Video shelves", "Poppy's pick"): "Back home" returns there. Never saved.
  /** The buttons the child sees and the approved videos on each. Any error = no buttons, no videos. */
  function shelfGroups() { try { return S.group(shelfData, approvedList()); } catch (e) { return { shelves: [], videos: {} }; } }
  /** The approved videos of the button the child opened; with no button open, none. */
  function shelfVideos() { var g = shelfGroups(); return (shelfId !== null && g.videos[shelfId]) || []; }

  var ICON_PATHS = {
    BOOK: 'M4 5.5C4 4.7 4.7 4 5.5 4H11v15H5.5C4.7 19 4 18.3 4 17.5zM13 4h5.5c.8 0 1.5.7 1.5 1.5v12c0 .8-.7 1.5-1.5 1.5H13zM6 20.2h12v1.6H6z',
    STAR: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z',
    NOTE: 'M9 4.2 20 2v13.3a3.2 3.2 0 1 1-2-3V6.6l-7 1.4v9.3a3.2 3.2 0 1 1-2-3z',
    PENCIL: 'M3 17.2V21h3.8L17.9 9.9l-3.8-3.8zM20.7 7.1a1 1 0 0 0 0-1.4l-2.4-2.4a1 1 0 0 0-1.4 0l-1.8 1.8 3.8 3.8z',
    HEART: 'M12 21s-8.5-5.3-8.5-11.4A4.6 4.6 0 0 1 12 7.2a4.6 4.6 0 0 1 8.5 2.4C20.500 15.7 12 21 12 21z',
    SUN: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4zM4.2 5.600l1.400-1.400 2.800 2.800-1.400 1.400zM15.600 17l1.400-1.400 2.800 2.800-1.400 1.400zM4.200 18.400l2.800-2.800 1.400 1.400-2.800 2.800zM15.600 7l2.800-2.800 1.400 1.400L17 8.400z'
  };
  /** The picture of a button. "Numbers" is the text 123. Built as elements, never from saved text. */
  function shelfPicture(icon) {
    if (icon === 'NUMBERS') return el('span', 'numbers', '123');
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('fill', 'currentColor'); p.setAttribute('d', ICON_PATHS[icon] || ICON_PATHS.STAR);
    svg.appendChild(p);
    return svg;
  }
  /** One button of the start page. It shows nothing from YouTube: a picture and the parent's own name. */
  function tile(shelf, inside) {
    var b, pic;
    if (look.start === 'BEAR') {
      // light button, thick outline, solid lip
      b = el('button', 'tile hello');
      pic = el('span', 'sq'); pic.appendChild(shelfPicture(shelf.icon));
      b.appendChild(pic); b.appendChild(el('span', 'tname', shelf.name));
      var next = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); next.setAttribute('viewBox', '0 0 24 24'); next.setAttribute('class', 'next'); next.setAttribute('aria-hidden', 'true');
      var np = document.createElementNS('http://www.w3.org/2000/svg', 'path'); np.setAttribute('d', 'M9.5 5l7 7-7 7'); np.setAttribute('fill', 'none'); np.setAttribute('stroke', 'currentColor'); np.setAttribute('stroke-width', '3'); np.setAttribute('stroke-linecap', 'round'); np.setAttribute('stroke-linejoin', 'round');
      next.appendChild(np); b.appendChild(next);
    } else if (look.start === 'PEEK') {
      // Up to three of the button's own APPROVED videos as small pictures:
      // YouTube's pictures, only cropped, nothing drawn on them. They are
      // decoration: the whole button opens the list, a picture starts nothing.
      b = el('button', 'tile peek');
      var three = el('span', 'three');
      for (var i = 0; i < 3; i++) {
        var one = inside[i];
        if (one && isVideoId(one.id)) { var im = el('img'); im.alt = ''; im.draggable = false; im.loading = 'lazy'; im.decoding = 'async'; im.src = 'https://i.ytimg.com/vi/' + one.id + '/mqdefault.jpg'; three.appendChild(im); }
        else three.appendChild(el('i'));
      }
      var line = el('span', 'line'); pic = el('span', 'ic'); pic.appendChild(shelfPicture(shelf.icon));
      line.appendChild(pic); line.appendChild(el('span', 'tname', shelf.name));
      b.appendChild(three); b.appendChild(line);
    } else {
      b = el('button', 'tile block tint-' + shelf.tint);
      pic = el('span', 'pic'); pic.appendChild(shelfPicture(shelf.icon));
      b.appendChild(pic); b.appendChild(el('span', 'tname', shelf.name));
    }
    b.type = 'button'; b.setAttribute('data-shelf', shelf.id); b.setAttribute('aria-label', shelf.name);
    b.addEventListener('click', function () { openShelf(shelf.id); });
    return b;
  }
  function openShelf(id) { if (gate !== 'CHILD') return; fromStart = false; shelfId = id; showHome(); }

  // ---- start page looks "Video shelves" and "Poppy's pick": approved videos right on the start page ----
  function svgEl(tag, attrs) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function lineIcon(d, cls) {
    var s = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', 'class': cls });
    s.appendChild(svgEl('path', { d: d, fill: 'none', stroke: 'currentColor', 'stroke-width': '2.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    return s;
  }
  /**
   * A video on the start page: YouTube's picture (only cropped and rounded, nothing on it) and the
   * saved name under it as text. One button. The tap goes through play(), like every other card.
   */
  function startCard(video) {
    var b = el('button', 'svid'); b.type = 'button';
    b.setAttribute('data-video', video.id); b.setAttribute('aria-label', 'Play: ' + video.title);
    var img = el('img', 'spic'); img.alt = ''; img.draggable = false; img.decoding = 'async'; img.loading = 'lazy';
    img.src = 'https://i.ytimg.com/vi/' + video.id + '/mqdefault.jpg';
    b.appendChild(img); b.appendChild(el('span', 'sname', video.title));
    b.addEventListener('click', function () { play(video.id, true); });
    return b;
  }
  function greeting() {
    var h = new Date().getHours();
    return (h >= 5 && h <= 11 ? 'Good morning!' : h >= 12 && h <= 17 ? 'Good afternoon!' : 'Good evening!') + ' What shall we watch?';
  }
  /** "Time left today": five flowers. Words and pictures only, nothing to tap. No limit = nothing. */
  function drawFlowers(box) {
    var t = readTime(), n = T.flowersLeft(t.limit, t.day.extraMinutes, t.day.usedSeconds);
    box.textContent = ''; box.hidden = n === null;
    if (n === null) return;
    box.appendChild(el('span', 'tl-words', 'Time left today'));
    var row = el('span', 'flowers'); row.setAttribute('role', 'img'); row.setAttribute('aria-label', n + ' of 5 flowers left');
    for (var i = 0; i < 5; i++) {
      var f = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', 'class': i < n ? 'flower lit' : 'flower spent' });
      [[12, 6], [18, 12], [12, 18], [6, 12]].forEach(function (p) { f.appendChild(svgEl('circle', { cx: p[0], cy: p[1], r: 4.2, 'class': 'petal' })); });
      f.appendChild(svgEl('circle', { cx: 12, cy: 12, r: 3.4, 'class': 'mid' }));
      row.appendChild(f);
    }
    box.appendChild(row);
  }
  var SHELF_ROW_MAX = 10, NEW_MAX = 8;
  /** "Video shelves": the bear says hello, the time left, then one sideways row of videos per button. */
  function buildShelves(box, g) {
    var top = el('div', 'stop'), hi = el('div', 'greet'), hb = el('span', 'hellobear greetbear'); hb.appendChild(bear(false));
    hi.appendChild(hb); hi.appendChild(el('div', 'bubble', greeting()));
    var tl = el('div', 'timeleft'); tl.id = 'time-flowers'; drawFlowers(tl);
    top.appendChild(hi); top.appendChild(tl); box.appendChild(top);
    g.shelves.forEach(function (sh) {
      var sec = el('section', 'vshelf');
      var head = el('button', 'shelf-all'); head.type = 'button';
      head.setAttribute('data-shelf-all', sh.id); head.setAttribute('aria-label', sh.name + ': see all');
      var sq = el('span', 'sq'); sq.appendChild(shelfPicture(sh.icon));
      var all = el('span', 'seeall', 'See all'); all.appendChild(lineIcon('M9 6l6 6-6 6', 'chev'));
      head.appendChild(sq); head.appendChild(el('span', 'shname', sh.name)); head.appendChild(all);
      head.addEventListener('click', function () { openShelf(sh.id); });
      var row = el('div', 'srow');
      (g.videos[sh.id] || []).slice(0, SHELF_ROW_MAX).forEach(function (v) { row.appendChild(startCard(v)); });
      sec.appendChild(head); sec.appendChild(row); box.appendChild(sec);
    });
  }
  /** "Poppy's pick": one big video for today, the buttons as bubbles, then the newest videos. */
  function buildPick(box, g) {
    var all = approvedList();
    var id = S.pickOfDay(all.map(function (v) { return v.id; }), todayNumber()), video = null;
    all.forEach(function (v) { if (v.id === id) video = v; });
    var top = el('div', 'ptop');
    if (video) {
      var left = el('div', 'pleft');
      left.appendChild(el('h2', 'shead', "Poppy's pick for today"));
      // Picture on top, the name on a coloured strip under it, a play picture BESIDE the name (nothing on the picture).
      var b = el('button', 'pickcard'); b.type = 'button'; b.id = 'pick-card';
      b.setAttribute('data-video', video.id); b.setAttribute('aria-label', 'Play: ' + video.title);
      var strip = el('span', 'pstrip'), go = el('span', 'pgo');
      strip.appendChild(el('span', 'pname', video.title)); strip.appendChild(go);
      b.appendChild(picture(video.id)); b.appendChild(strip);
      b.addEventListener('click', function () { play(video.id, true); });
      left.appendChild(b); top.appendChild(left);
    }
    var bubbles = el('div', 'bubbles');
    g.shelves.forEach(function (sh) {
      var bb = el('button', 'bub'); bb.type = 'button'; bb.setAttribute('data-shelf', sh.id); bb.setAttribute('aria-label', sh.name);
      var ball = el('span', 'ball tint-' + sh.tint); ball.appendChild(shelfPicture(sh.icon));
      bb.appendChild(ball); bb.appendChild(el('span', 'bname', sh.name));
      bb.addEventListener('click', function () { openShelf(sh.id); });
      bubbles.appendChild(bb);
    });
    top.appendChild(bubbles); box.appendChild(top);
    // The newest approved videos (by the saved list's "addedAt"), the pick itself left out.
    var added = {};
    try { library.videos.forEach(function (v) { added[v.id] = v.addedAt; }); } catch (e) {}
    var fresh = S.newest(all, added, NEW_MAX, video ? video.id : null);
    if (fresh.length) {
      box.appendChild(el('h2', 'shead newhead', 'New videos'));
      var grid = el('div', 'newgrid');
      fresh.forEach(function (v) { grid.appendChild(startCard(v)); });
      box.appendChild(grid);
    }
  }

  // ---------------------------------------------------------------- cards

  /** YouTube's picture, only cropped and rounded by the card. Nothing is drawn on it. */
  function picture(id) {
    var img = document.createElement('img');
    img.className = 'pic'; img.alt = ''; img.draggable = false; img.decoding = 'async'; img.loading = 'lazy';
    img.onerror = function () {
      // The big picture does not exist for every video; the small one does.
      img.onerror = null;
      img.src = 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg';
    };
    img.src = 'https://i.ytimg.com/vi/' + id + '/maxresdefault.jpg';
    return img;
  }

  /** One card = one button. The name is shown exactly as saved (textContent, never as HTML). */
  function card(video, small) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = small ? 'card small' : 'card';
    b.setAttribute('data-video', video.id);
    b.setAttribute('aria-label', 'Play: ' + video.title);
    var strip = document.createElement('div'); strip.className = 'strip';
    var words = document.createElement('div'); words.className = 'words';
    var name = document.createElement('div'); name.className = 'name'; name.textContent = video.title;
    // The channel's name: shown by the "Toy block" and "Picture first" looks (app.css).
    var by = document.createElement('div'); by.className = 'by'; by.textContent = video.channelTitle || '';
    var go = document.createElement('div'); go.className = 'go';
    words.appendChild(name); words.appendChild(by);
    strip.appendChild(words); strip.appendChild(go);
    b.appendChild(picture(video.id)); b.appendChild(strip);
    // A card under the player keeps where the child came from; a card in a button's list belongs to that list.
    b.addEventListener('click', function () { play(video.id, small ? fromStart : false); });
    return b;
  }

  function fill(box, videos, small) {
    box.textContent = '';
    for (var i = 0; i < videos.length; i++) box.appendChild(card(videos[i], small));
  }

  // --------------------------------------------------------------- screens

  var SCREENS = ['cannot', 'agree', 'privacy', 'pin', 'parent', 'preview', 'addtime', 'home', 'timeup', 'player'];
  /** Exactly one screen shows. Any screen but the player closes the player. */
  function show(id) {
    // The child's own screens let a healthy player rest (see restPlayer); every other screen removes it.
    if (id === 'home' || id === 'timeup') restPlayer(); else if (id !== 'player' && id !== 'preview') closePlayer();
    if (id !== 'parent') closeAsk();
    for (var i = 0; i < SCREENS.length; i++) $(SCREENS[i]).hidden = SCREENS[i] !== id;
    window.scrollTo(0, 0);
    var inner = $(id).querySelectorAll('.doc-scroll, .pv-info');   // the parent's screens scroll inside themselves
    for (var s = 0; s < inner.length; s++) inner[s].scrollTop = 0;
  }

  /** The child home. Also the place every doubt in the player ends. */
  function showHome() {
    restPlayer();
    if (!mayUseChildMode()) { route(); return; }
    gate = 'CHILD';
    if (timeIsUpNow()) { $('lock2-hint').hidden = true; show('timeup'); return; }   // instead of everything else
    var g = shelfGroups();
    var open = null;
    for (var i = 0; i < g.shelves.length; i++) if (g.shelves[i].id === shelfId) open = g.shelves[i];
    if (!open) shelfId = null;              // the button is gone or empty: back to the start page
    var tiles = $('tiles'), built = false; tiles.textContent = '';
    if (open) {
      // one button's list
      fill($('grid'), g.videos[open.id], false);
      $('shelf-icon').textContent = ''; $('shelf-icon').appendChild(shelfPicture(open.icon));
      $('shelf-name').textContent = open.name;
    } else {
      // the start page. With no approved video there is no button: "No videos yet".
      $('grid').textContent = '';
      tiles.className = look.start === 'TILES' ? 'tiles' : look.start === 'SHELVES' ? 'start look-shelves' : look.start === 'PICK' ? 'start look-pick' : 'tiles one';
      if (look.start === 'SHELVES' || look.start === 'PICK') {
        // These two looks show approved videos on the start page itself. Only from the groups / approvedList().
        if (g.shelves.length) { if (look.start === 'SHELVES') buildShelves(tiles, g); else buildPick(tiles, g); }
        built = true;
      }
      if (look.start === 'BEAR' && g.shelves.length) {
        // The bear says hello. Words only; nothing here can be tapped.
        var top = el('div', 'hello-top'), hb = el('span', 'hellobear'); hb.appendChild(bear(false));
        top.appendChild(hb); top.appendChild(el('div', 'bubble', 'Hello! What shall we watch?'));
        tiles.appendChild(top);
      }
      if (!built) g.shelves.forEach(function (sh) { tiles.appendChild(tile(sh, g.videos[sh.id] || [])); });
    }
    // In the "Bear says hello" and "Video shelves" looks the big bear greets, so the small one in the bar rests.
    var smallBear = !((look.start === 'BEAR' || look.start === 'SHELVES') && !open && g.shelves.length);
    tiles.hidden = !!open; $('grid').hidden = !open;
    $('brand').hidden = !!open; $('brand-bear').hidden = !!open || !smallBear;
    $('shelf-back').hidden = $('shelf-head').hidden = !open;
    $('empty').hidden = g.shelves.length > 0;
    $('lock-hint').hidden = true;
    drawOffline();
    show('home');
  }

  // ---------------------------------------------------------------- player

  // One player at a time. It is used by Child Mode (approved videos only)
  // and by "Watch" in Parent Mode. `allowed` is asked twice a second; when
  // it says no, or on any doubt, the player is removed and `gone` runs.
  var player = null, timer = null, startTimer = null, VID = '', ready = false;
  var stageEl = null, allowed = null, gone = null;
  var apiWanted = false, apiReady = false, pending = null;
  var frameLoads = 0, unknown = 0;
  var UNKNOWN_MAX = 4;          // about 2 seconds of "playing, but will not say what"
  // ONE KEPT PLAYER (iPhone): Safari lets a video with sound start by itself only in a player that a
  // finger has already tapped. So the CHILD's player is not thrown away between videos: it is paused,
  // rests out of sight ("parked"), and the next video is loaded into the same player. Parent Mode, the
  // PIN screen and every doubt still remove it completely. While parked it is watched: if it plays, it
  // is removed.
  var parked = false, parkTimer = null, parkNoise = 0, lastId = '';
  var switching = 0, prevId = '', started = true, endWait = 0;
  var SWITCH_MAX = 8;           // about 4 seconds for the kept player to show the new video
  var READY_WAIT_MS = 30000;    // no answer from the player at all = leave

  // While a video PLAYS the phone's screen is asked to stay on (the browser's own "screen wake lock").
  // Not while paused, resting or closed, so a forgotten phone still locks itself. The browser drops the
  // lock by itself when the page is not visible. A browser without it: nothing happens, as before.
  var wake = null, wakeWanted = false, wakeAsking = false;
  function keepAwake(on) {
    wakeWanted = !!on;
    if (!wakeWanted) { if (wake) { var w = wake; wake = null; try { w.release().catch(function () {}); } catch (e) {} } return; }
    if (wake || wakeAsking || document.hidden) return;
    try {
      if (!navigator.wakeLock || !navigator.wakeLock.request) return;
      wakeAsking = true;
      navigator.wakeLock.request('screen').then(function (lock) {
        wakeAsking = false;
        if (!wakeWanted) { try { lock.release().catch(function () {}); } catch (e) {} return; }
        wake = lock;
        lock.addEventListener('release', function () { if (wake === lock) wake = null; });
      }).catch(function () { wakeAsking = false; });
    } catch (e) { wakeAsking = false; }
  }

  /** Every way out of the player screen ends full screen first (where the browser lets a page do that). */
  function endFullScreen() {
    try {
      if (document.fullscreenElement && document.exitFullscreen) { var p = document.exitFullscreen(); if (p && p.catch) p.catch(function () {}); }
      else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (e) {}
  }

  /** Removes the player completely. */
  function closePlayer() {
    endFullScreen(); keepAwake(false);
    if (timer) { clearInterval(timer); timer = null; }
    if (startTimer) { clearTimeout(startTimer); startTimer = null; }
    if (parkTimer) { clearInterval(parkTimer); parkTimer = null; }
    parked = false; switching = 0; lastId = '';
    pending = null;
    try { if (player && player.stopVideo) player.stopVideo(); } catch (e) {}
    try { if (player && player.destroy) player.destroy(); } catch (e) {}
    player = null; ready = false; VID = '';
    if (stageEl) stageEl.textContent = '';
    stageEl = null; allowed = null; gone = null;
  }
  /** Any doubt: remove the player and go where its owner said. */
  function leave() { var g = gone; closePlayer(); if (g) g(); }

  /** The child's player, healthy and answering: pause it and let it rest for the next video. Anything else: remove it. */
  function restPlayer() {
    if (parked) return;
    if (!(player && ready && stageEl && stageEl === $('stage') && document.getElementById('yt'))) { closePlayer(); return; }
    if (timer) { clearInterval(timer); timer = null; }
    endFullScreen(); keepAwake(false);
    try { player.pauseVideo(); } catch (e) { closePlayer(); return; }
    lastId = VID; VID = ''; allowed = null; gone = null; switching = 0;
    parked = true; parkNoise = 0;
    parkTimer = setInterval(parkCheck, 500);
  }
  /** A resting player must stay silent and belongs to Child Mode only. */
  function parkCheck() {
    if (!parked) return;
    if (gate !== 'CHILD' || !player) { closePlayer(); return; }
    var s = -1; try { s = player.getPlayerState(); } catch (e) { closePlayer(); return; }
    if (s === 1 || s === 3) {
      parkNoise++;
      try { player.pauseVideo(); } catch (e) {}
      if (parkNoise >= UNKNOWN_MAX) closePlayer();        // it will not stay paused: remove it
    } else parkNoise = 0;
  }

  function loadApi() {
    if (apiWanted) return;
    apiWanted = true;
    var s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = function () { apiWanted = false; leave(); };   // no internet: nothing can play
    document.head.appendChild(s);
  }
  window.onYouTubeIframeAPIReady = function () {
    apiReady = true;
    if (pending) { var p = pending; pending = null; p(); }
  };

  // Which video is showing? Asked in two ways, as in the Android app.
  function currentId() { try { var d = player.getVideoData(); return (d && d.video_id) || ''; } catch (e) { return ''; } }
  function urlId() { try { var m = /[?&]v=([A-Za-z0-9_-]{11})/.exec(player.getVideoUrl() || ''); return m ? m[1] : ''; } catch (e) { return ''; } }
  function isPlaying() { try { return !!(player && ready && player.getPlayerState() === 1); } catch (e) { return false; } }

  /** Runs twice a second and on every change of the player. Any doubt = leave. */
  function check() {
    if (!player || !ready) return;
    if (parked) { parkCheck(); return; }            // a resting player has its own check
    if (!allowed || !allowed(VID)) { leave(); return; }
    var a = currentId(), b = urlId();
    if (switching) {
      // The kept player was just told to show VID. Until it does, it may still name the video
      // before (and only that one); if it has not changed in time, that is a doubt like any other.
      if ((a || b) && (!a || a === VID) && (!b || b === VID)) switching = 0;
      else {
        if ((a && a !== VID && a !== prevId) || (b && b !== VID && b !== prevId)) { leave(); return; }
        if (--switching <= 0) { leave(); return; }
        return;
      }
    }
    if ((a && a !== VID) || (b && b !== VID)) { leave(); return; }           // wrong video
    var s = -1; try { s = player.getPlayerState(); } catch (e) {}
    if (!started) {
      // A kept player may still say "ended" (of the video before) for a moment.
      if (s !== 0) started = true;
      else { if (++endWait > SWITCH_MAX) leave(); return; }
    }
    if (!(a || b) && (s === 1 || s === 3)) {
      unknown++;
      if (unknown >= UNKNOWN_MAX) { leave(); return; }                        // plays, but will not say what
    } else unknown = 0;
    keepAwake(s === 1);
    if (stageEl === $('stage')) countTick(s === 1);                           // watch time: child player only
    if (s === 0) { var g = gone; restPlayer(); if (g) g(); }                  // the video ended
  }

  /** Puts YouTube's player for this video into the stage. */
  function mount(stage, id, allowedFn, goneFn) {
    // Another video picked from the list under the playing one: the same player is used again.
    if (!parked && player && ready && stageEl === stage && stage === $('stage')) restPlayer();
    if (parked && player && ready && stageEl === stage && stage === $('stage') && isVideoId(id) && allowedFn(id)) {
      // The kept player: same frame, same guards, the next video.
      clearInterval(parkTimer); parkTimer = null; parked = false;
      VID = id; allowed = allowedFn; gone = goneFn; unknown = 0;
      switching = SWITCH_MAX; prevId = lastId; started = false; endWait = 0;
      var loaded = true;
      try { player.loadVideoById(id); } catch (e) { loaded = false; }
      if (loaded) { timer = setInterval(check, 500); return; }
    }
    closePlayer();
    if (!isVideoId(id) || !allowedFn(id)) { goneFn(); return; }
    stageEl = stage; VID = id; allowed = allowedFn; gone = goneFn; frameLoads = 0; unknown = 0; started = true;

    // We write the frame ourselves (YouTube's documentation allows this), so
    // that it is shut in from its very first moment:
    // no "allow-popups", no "allow-top-navigation", no "allow-forms".
    // The frame cannot open a window or an app, and cannot replace this page.
    var f = document.createElement('iframe');
    f.id = 'yt';
    f.title = 'YouTube video player';
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    // Full screen with YouTube's own button: the CHILD's player only (as in the Android app). The
    // parent's "Watch" has none, so it always closes with Parent Mode. Poppy has no button of its
    // own for it and draws nothing over the player.
    var fs = stage === $('stage');
    f.setAttribute('allow', 'autoplay; encrypted-media' + (fs ? '; fullscreen' : ''));
    if (fs) f.setAttribute('allowfullscreen', '');
    f.src = 'https://www.youtube.com/embed/' + id +
      '?enablejsapi=1&playsinline=1&rel=0&disablekb=1&iv_load_policy=3&fs=' + (fs ? 1 : 0) +
      '&origin=' + encodeURIComponent(location.origin);
    // The frame loads once. A second load = a tap sent it to another page.
    f.addEventListener('load', function () {
      frameLoads++;
      if (frameLoads > 1 && document.getElementById('yt') === f) { if (VID) leave(); else closePlayer(); }
    });
    stage.appendChild(f);

    var attach = function () {
      if (VID !== id || !document.getElementById('yt')) return;
      player = new YT.Player('yt', {
        events: {
          onReady: function (e) {
            if (VID !== id) return;
            ready = true;
            if (startTimer) { clearTimeout(startTimer); startTimer = null; }
            if (!document.hidden) { try { e.target.playVideo(); } catch (x) {} }
          },
          onStateChange: function () { check(); },
          onError: function () { if (document.getElementById('yt') !== f) return; if (VID) leave(); else closePlayer(); }   // the video cannot be shown
        }
      });
      timer = setInterval(check, 500);
    };
    startTimer = setTimeout(function () { if (VID === id && !ready) leave(); }, READY_WAIT_MS);
    if (apiReady) attach(); else { pending = attach; loadApi(); }
  }

  /** Child Mode: plays only an approved video, and only while it stays approved. */
  function play(id, start) {
    var video = findApproved(id);
    if (!video) { showHome(); return; }       // not approved = never played
    if (gate !== 'CHILD' || !mayUseChildMode()) { route(); return; }
    if (timeIsUpNow()) { showHome(); return; }   // time is up: no new video starts
    resetCount();
    fromStart = !!start;
    $('title').textContent = video.title;
    $('channel').textContent = video.channelTitle || '';
    // The list under the player = the other videos of the SAME button.
    shelfId = S.shelfIdFor(shelfData, video.channelId);
    fill($('more'), shelfVideos().filter(function (v) { return v.id !== video.id; }), true);
    show('player');
    mount($('stage'), video.id, function (v) { return gate === 'CHILD' && !!findApproved(v); }, homeFromPlayer);
  }
  /** Out of the player: to the start page when the video was picked there, else to the button's list as before. */
  function homeFromPlayer() { if (fromStart) { fromStart = false; shelfId = null; } showHome(); }

  $('back').addEventListener('click', homeFromPlayer);
  $('shelf-back').addEventListener('click', function () { fromStart = false; shelfId = null; showHome(); });
  // The flowers follow the time (the other phone's watching can arrive while the start page shows).
  setInterval(function () { var f = $('time-flowers'); if (f && gate === 'CHILD' && !$('home').hidden) { try { drawFlowers(f); } catch (e) {} } }, 30000);

  // Without internet Poppy still opens (sw.js keeps its own files), but no video can play.
  function drawOffline() { $('offline').hidden = navigator.onLine !== false; }
  window.addEventListener('online', drawOffline);
  window.addEventListener('offline', drawOffline);
  // Keep a copy of Poppy's own files on the phone. If this fails, Poppy works as before, online only.
  try {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost'))
      navigator.serviceWorker.register('sw.js').catch(function () {});
  } catch (e) {}

  // No background play: pause whenever this page is not visible.
  function pauseNow() { try { if (player && ready) player.pauseVideo(); } catch (e) {} }
  document.addEventListener('visibilitychange', function () { if (document.hidden) pauseNow(); });
  window.addEventListener('pagehide', pauseNow);

  // A child's long press, drag or pinch must do nothing.
  ['contextmenu', 'dragstart', 'gesturestart', 'gesturechange'].forEach(function (n) {
    document.addEventListener(n, function (e) { e.preventDefault(); });
  });

  // ======================================================================
  // Step W3: saved things, agreement, PIN, Parent Mode gate
  // ======================================================================

  // Shown in Parent Mode > About, so the parent can see which copy of Poppy a phone is running. Change it with every upload.
  var APP_VERSION = '2027-01-02 N (sharing: longer lists, exchange on coming back)';
  var PRIVACY_VERSION = 5;   // raise when PRIVACY_TEXT changes what Poppy stores or does
  var PRIVACY_TEXT =
    'Poppy uses YouTube API Services to find videos and channels and to play videos.\n\n' +
    'By using Poppy you agree to be bound by the YouTube Terms of Service:\nhttps://www.youtube.com/t/terms\n\n' +
    'Google Privacy Policy:\nhttps://policies.google.com/privacy\n\n' +
    'WHAT POPPY KEEPS, AND WHERE\n' +
    'Everything Poppy saves stays in this browser on this phone, unless you switch on sharing with your ' +
    'other phone (see below). Poppy has no accounts, no tracking, no analytics and no adverts of its own. ' +
    'In this browser Poppy ' +
    'keeps: that you agreed to this text, your PIN (only as a scrambled check value), the count of wrong ' +
    'PIN tries, your YouTube API key, the videos and channels you saved with their names from YouTube, ' +
    'your blocked words, your start page buttons (their names and which channel belongs to which), ' +
    'how many searches were made today, the daily watch time you set and how long was watched today, ' +
    'and a watch history for you (which video, when, for how long; kept for 30 days; you can clear it ' +
    'in Parent Mode). Videos that YouTube marks as "made for kids" are never written into the history.\n\n' +
    'WHERE THE PAGE COMES FROM\n' +
    'Poppy is a web page. Its files are handed out by GitHub Pages. Like every website, that host sees ' +
    'your phone\'s internet address when the page loads. Poppy sends it nothing else.\n\n' +
    'WHAT YOUTUBE DOES\n' +
    'Videos are played by YouTube\'s own player inside Poppy, and the pictures come from YouTube. ' +
    'The player is run by YouTube, not by Poppy: it may show advertisements, and it may store and read ' +
    'information on this phone (for example cookies) and send information to YouTube and Google, as ' +
    'described in Google\'s Privacy Policy. Poppy does not block or change this. When Poppy asks YouTube ' +
    'for videos and channels, it sends your API key, this website\'s name, what you searched for and the ' +
    'links you opened.\n\n' +
    'WITHOUT INTERNET\n' +
    'So that Poppy still opens without internet, the browser keeps a copy of Poppy\'s own files on this ' +
    'phone (the page itself, not your list and nothing from YouTube). Videos need internet to play. ' +
    'Poppy also remembers the look you chose (cards, start page).\n\n' +
    'SHARING WITH YOUR OTHER PHONE (ONLY IF YOU SWITCH IT ON)\n' +
    'If you switch on sharing in Parent Mode, Poppy sends your list (videos, channels, your decisions, ' +
    'blocks, start page buttons, the daily limit and today\'s watch time) to a Firebase database that ' +
    'YOU created in your own Google account, and reads it from there. Before it leaves the phone the ' +
    'list is scrambled with your family code, which only your phones know, so Google cannot read it. ' +
    'Google sees your phone\'s internet address and when it connects. The PIN, the API key and the ' +
    'watch history are never sent. Google also sees the address of your box and the size and time of each ' +
    'upload. On this phone Poppy then also keeps the address of your database, the family code (readable ' +
    'in this browser\'s storage), a copy of the last shared list and a random name for this phone. ' +
    '"Stop sharing" ends it on this phone and removes these; to delete the stored copy, ' +
    'delete it in your Firebase console. Without sharing, nothing of this happens.\n\n' +
    'KEEPING IT FRESH, AND DELETING\n' +
    'Saved names from YouTube are refreshed at least every 30 days; what cannot be refreshed is hidden. ' +
    'You can remove any channel or word, and hide or block any video, in Parent Mode. To delete everything ' +
    'Poppy has stored, remove this website\'s data in the phone\'s settings (iPhone: Settings > Safari > ' +
    'Advanced > Website Data), and remove the Poppy icon. This does not delete anything that YouTube or ' +
    'Google have stored; for that, use YouTube or your Google Account.\n\n' +
    'Poppy is a private family app. It is made for a parent to set up and for a child to watch.';

  function hasAgreed() { try { return parseInt(readRaw(K_AGREED) || '0', 10) >= PRIVACY_VERSION; } catch (e) { return false; } }

  // ---- the PIN: only a salted, slow hash (PBKDF2) is saved, never the PIN ----
  var PIN_ROUNDS = 150000;
  function b64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function unb64(text) { var s = atob(text), out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  function hashPin(pin, salt, rounds) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
      .then(function (key) { return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: rounds }, key, 256); })
      .then(function (bits) { return new Uint8Array(bits); });
  }
  /** Something is saved under the PIN's name (even if damaged: then no PIN can ever match). */
  function hasPin() { try { return readRaw(K_PIN) !== null; } catch (e) { return true; } }
  function savePin(pin) {
    if (!R.isPin(pin)) return Promise.reject(new Error('not a PIN'));
    var salt = crypto.getRandomValues(new Uint8Array(16));
    return hashPin(pin, salt, PIN_ROUNDS).then(function (hash) {
      write(K_PIN, JSON.stringify({ v: 1, rounds: PIN_ROUNDS, salt: b64(salt), hash: b64(hash) }));
      write(K_LOCK, JSON.stringify({ fails: 0, setAt: 0, until: 0 }));
    });
  }
  /** True only for the right PIN. Anything unreadable or broken = false. */
  function pinMatches(pin) {
    var rec;
    try {
      rec = JSON.parse(readRaw(K_PIN));
      if (!rec || rec.v !== 1 || !Number.isInteger(rec.rounds) || rec.rounds < 100000 || rec.rounds > 5000000) return Promise.resolve(false);
      var salt = unb64(rec.salt), want = unb64(rec.hash);
      if (salt.length !== 16 || want.length !== 32 || !R.isPin(pin)) return Promise.resolve(false);
      return hashPin(pin, salt, rec.rounds).then(function (got) {
        var diff = 0; for (var i = 0; i < 32; i++) diff |= got[i] ^ want[i];
        return diff === 0;
      }, function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function readLock() {
    var saved = null;
    try { var raw = readRaw(K_LOCK); saved = raw === null ? null : JSON.parse(raw); } catch (e) { saved = 'unreadable'; }
    return R.cleanLock(saved, Date.now());
  }
  function writeLock(lock) { write(K_LOCK, JSON.stringify(lock)); }

  // ---- the gate ----
  var gate = 'CHILD';            // CHILD, PIN or PARENT. Never saved.
  var readingPrivacy = false;

  /** Child Mode opens only after the agreement and once a PIN exists. */
  function mayUseChildMode() { return canSave && canHash && hasAgreed() && hasPin(); }

  /** Decides which screen shows. Called at start and whenever something changed. */
  function route() {
    document.body.classList.toggle('parent-side', gate !== 'CHILD');
    if (!canSave || !canHash) {
      $('cannot-why').textContent = !canSave
        ? 'This browser does not let Poppy save anything (private browsing?). Without that, Poppy cannot keep the parent PIN, so it stays closed. Open Poppy in a normal Safari window.'
        : 'This page was not opened over a safe (https) address, so Poppy cannot protect the parent PIN. It stays closed.';
      show('cannot'); return;
    }
    if (!hasAgreed()) { gate = 'CHILD'; show('agree'); return; }
    if (!hasPin()) { gate = 'CHILD'; startCreatePin(); return; }
    if (gate === 'PARENT') {
      if (wantTime) { drawAddTime(); show('addtime'); }
      else if (previewing) show('preview');
      else { show('parent'); renderParent(); if (pendingImport) askImport(); }
      return;
    }
    if (gate === 'PIN') { if (readingPrivacy) show('privacy'); else show('pin'); return; }
    showHome();
  }

  function toChild() {
    gate = 'CHILD'; readingPrivacy = false; previewing = false; stopPinTimer();
    shelfId = null; fromStart = false; editing = null;   // Child Mode always starts on the start page
    page = null; lastShown = null; reviewTab = 'WAITING';   // the open page of Parent Mode is forgotten
    wantTime = false; showSecret = false;
    // The family code and anything half-typed must not stay in the page behind Child Mode.
    $('share-secret-code').textContent = ''; $('share-secret-host').textContent = ''; $('share-secret').hidden = true;
    $('share-code').value = ''; $('share-host').value = '';
    lastStep = null; message = null;
    document.body.classList.remove('parent-side');
    route();
  }

  // ---- agreement ----
  // The same words in every place, cut into parts at the empty lines; a line in capitals is a part's heading.
  function privacyInto(box) {
    box.textContent = '';
    PRIVACY_TEXT.split('\n\n').forEach(function (block) {
      var nl = block.indexOf('\n'), first = nl < 0 ? '' : block.slice(0, nl), sec = el('div', 'sec');
      if (first && /^[A-Z][A-Z ,'()]+$/.test(first)) { sec.appendChild(el('div', 'sh', first)); sec.appendChild(el('div', 'sb', block.slice(nl + 1))); }
      else sec.appendChild(el('div', 'sb', block));
      box.appendChild(sec);
    });
  }
  var texts = document.querySelectorAll('.privacy-text');
  for (var t = 0; t < texts.length; t++) privacyInto(texts[t]);
  $('agree-yes').addEventListener('click', function () {
    try { write(K_AGREED, String(PRIVACY_VERSION)); } catch (e) { canSave = false; }
    // Ask the browser not to throw Poppy's saved list away by itself. It may say no.
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
    route();
  });
  $('privacy-back').addEventListener('click', function () { readingPrivacy = false; route(); });
  $('pin-privacy').addEventListener('click', function () { if (gate === 'PIN') { readingPrivacy = true; route(); } });

  // ---- PIN screen (one screen, two jobs: choosing the PIN, and the lock) ----
  var pinJob = '';           // 'create' or 'enter'
  var firstPin = null, entered = '', busy = false, pinTimer = null, noteText = '', noteBad = false;

  var pad = $('pad');
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].forEach(function (k) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = k === '' ? 'key empty' : 'key';
    if (k === '') { b.disabled = true; b.setAttribute('aria-hidden', 'true'); }
    else if (k === 'del') { b.className = 'key del'; b.appendChild(icon('del')); b.setAttribute('aria-label', 'Delete last number'); b.addEventListener('click', function () { onDelete(); }); }
    else { b.textContent = k; b.addEventListener('click', function () { onDigit(k); }); }
    b.setAttribute('data-key', k);
    pad.appendChild(b);
  });

  function stopPinTimer() { if (pinTimer) { clearInterval(pinTimer); pinTimer = null; } }

  function drawPin() {
    var waitLeft = pinJob === 'enter' ? R.remainingMs(readLock(), Date.now()) : 0;
    var waiting = waitLeft > 0;
    $('pin-title').textContent = pinJob === 'create' ? (firstPin === null ? 'Choose a parent PIN' : 'Type the PIN again') : 'Parent PIN';
    var dots = $('pin-dots').children;
    for (var i = 0; i < dots.length; i++) dots[i].className = i < entered.length ? 'on' : '';
    $('pin-dots').setAttribute('aria-label', entered.length + ' of ' + R.PIN_LENGTH + ' numbers typed');
    var note = $('pin-note');
    if (waiting) {
      var sec = Math.ceil(waitLeft / 1000);
      note.textContent = 'Too many wrong tries. Wait ' + Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2);
      note.className = 'note bad';
    } else { note.textContent = noteText || (pinJob === 'enter' ? 'Type your ' + R.PIN_LENGTH + ' numbers' : ''); note.className = noteBad ? 'note bad' : 'note'; }
    var keys = pad.querySelectorAll('.key:not(.empty)');
    for (var k = 0; k < keys.length; k++) keys[k].disabled = waiting || busy;
    $('pin-back').hidden = pinJob !== 'enter';
    $('pin-privacy').hidden = pinJob !== 'enter';
  }

  function startCreatePin() {
    pinJob = 'create'; firstPin = null; entered = ''; busy = false;
    noteText = 'For parents. You need this PIN to open Parent Mode.'; noteBad = false;
    stopPinTimer(); drawPin(); show('pin');
  }

  function startEnterPin() {
    gate = 'PIN'; readingPrivacy = false;
    pinJob = 'enter'; entered = ''; busy = false; noteText = ''; noteBad = false;
    stopPinTimer(); pinTimer = setInterval(drawPin, 500);
    touched(); drawPin(); route();
  }

  function onDelete() { if (busy) return; entered = entered.slice(0, -1); drawPin(); }

  function onDigit(d) {
    if (busy || entered.length >= R.PIN_LENGTH) return;
    if (pinJob === 'enter' && R.remainingMs(readLock(), Date.now()) > 0) return;
    entered += d; drawPin();
    if (entered.length < R.PIN_LENGTH) return;
    var pin = entered;

    if (pinJob === 'create') {
      if (firstPin === null) {
        firstPin = pin; entered = ''; noteText = 'Type the same ' + R.PIN_LENGTH + ' numbers once more.'; noteBad = false; drawPin();
      } else if (pin !== firstPin) {
        firstPin = null; entered = ''; noteText = 'The two PINs were not the same. Choose a PIN again.'; noteBad = true; drawPin();
      } else {
        busy = true; drawPin();
        savePin(pin).then(function () {
          busy = false; firstPin = null; entered = '';
          gate = 'PARENT'; openParentTab(); touched(); route();   // first start: straight into Parent Mode
        }, function () {
          busy = false; firstPin = null; entered = '';
          noteText = 'The PIN could not be saved. Try again.'; noteBad = true; drawPin();
        });
      }
      return;
    }

    // The lock. The wrong try is written down BEFORE the PIN is checked, so
    // closing the page in the middle cannot win a free try.
    var before = readLock(), counted = R.afterWrong(before, Date.now());
    try { writeLock(counted); } catch (e) { entered = ''; noteText = 'Poppy could not save. Try again.'; noteBad = true; drawPin(); return; }
    busy = true; drawPin();
    pinMatches(pin).then(function (ok) {
      busy = false; entered = '';
      if (gate !== 'PIN') return;                        // the screen was left meanwhile: nothing opens
      if (ok) {
        try { writeLock({ fails: 0, setAt: 0, until: 0 }); } catch (e) {}
        stopPinTimer(); gate = 'PARENT'; openParentTab(); touched(); route();
        return;
      }
      var left = R.triesLeft(counted);
      noteText = left > 1 ? 'Wrong PIN. ' + left + ' tries left.' : left === 1 ? 'Wrong PIN. 1 try left.' : 'Wrong PIN.';
      noteBad = true; drawPin();
    });
  }

  $('pin-back').addEventListener('click', toChild);
  // Leaving Parent Mode by the button: tell the other phone what changed.
  $('start-child').addEventListener('click', function () { toChild(); exchange(); });

  // ---- the lock on the child home: it must be HELD for 2 seconds ----
  // Counted with the clock, so switching animations off cannot shorten it.
  var HOLD_MS = 2000;
  var wantTime = false;   // the PIN was asked from "Time is up": it opens "Add time", not Parent Mode
  function wireLock(lock, hint, screen, forTime) {
    var holdStart = 0, holdTimer = null;
    function open() { wantTime = forTime; startEnterPin(); }
    function holdEnd(opening) {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      var wasHolding = holdStart > 0, held = wasHolding ? Date.now() - holdStart : 0;
      holdStart = 0; lock.classList.remove('holding');
      if (opening && held >= HOLD_MS && gate === 'CHILD' && !$(screen).hidden) open();
      else if (wasHolding) hint.hidden = false;      // also for the very shortest tap
    }
    lock.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      holdStart = Date.now(); lock.classList.add('holding');
      try { lock.setPointerCapture(e.pointerId); } catch (x) {}
      holdTimer = setTimeout(function () { holdEnd(true); }, HOLD_MS);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { lock.addEventListener(n, function () { if (holdStart) holdEnd(false); }); });
    // A screen reader or a keyboard "presses" without holding; the PIN still protects.
    lock.addEventListener('click', function (e) { if (e.detail === 0 && gate === 'CHILD' && !$(screen).hidden) open(); });
  }
  wireLock($('lock'), $('lock-hint'), 'home', false);
  wireLock($('lock2'), $('lock2-hint'), 'timeup', true);

  // ---- "Add time for today" (after the PIN, from "Time is up") ----
  function minutesText(seconds) { var m = Math.floor(seconds / 60); return m === 1 ? '1 minute' : m + ' minutes'; }
  function drawAddTime() {
    var t = readTime();
    $('addtime-now').textContent = 'Watched today: ' + minutesText(t.day.usedSeconds) + '. Limit: ' + (t.limit ? minutesText((t.limit + t.day.extraMinutes) * 60) + (t.day.extraMinutes ? ' (with the time you added)' : '') : 'none') + '.';
  }
  var addButtons = document.querySelectorAll('#addtime [data-add]');
  for (var ab = 0; ab < addButtons.length; ab++) (function (b) {
    b.addEventListener('click', function () {
      if (gate !== 'PARENT' || !wantTime) return;
      try { var t = readOwnTime(); t.day = T.addExtra(t.day, parseInt(b.getAttribute('data-add'), 10)); writeTime(t); } catch (e) {}
      toChild(); exchange();
    });
  })(addButtons[ab]);
  $('addtime-back').addEventListener('click', toChild);
  $('addtime-parent').addEventListener('click', function () { if (gate === 'PARENT') { wantTime = false; openParentTab(); route(); } });
  // A new day ends "Time is up" by itself.
  setInterval(function () { if (gate === 'CHILD' && !$('timeup').hidden && !timeIsUpNow()) showHome(); }, 30000);

  // ---- Parent Mode and the PIN screen close by themselves ----
  var IDLE_MS = 2 * 60 * 1000, lastTouch = Date.now();
  function touched() { lastTouch = Date.now(); }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (n) { document.addEventListener(n, touched, true); });
  // While a "Watch" preview is really playing, Parent Mode may stay open
  // up to 10 minutes after the last touch (the parent is watching, not touching).
  var WATCH_IDLE_MS = 10 * 60 * 1000;
  setInterval(function () {
    if (gate === 'CHILD') return;
    var limit = (gate === 'PARENT' && previewing && isPlaying()) ? WATCH_IDLE_MS : IDLE_MS;
    if (Date.now() - lastTouch >= limit) toChild();
  }, 1000);
  function leftPage() { if (gate !== 'CHILD') toChild(); }
  document.addEventListener('visibilitychange', function () { if (document.hidden) leftPage(); });
  window.addEventListener('pagehide', leftPage);
  // A page brought back from the browser's memory starts in Child Mode again.
  window.addEventListener('pageshow', function (e) { if (e.persisted) toChild(); });

  // ======================================================================
  // Step W4: Parent Mode. A home page with a list, and one page per entry
  // (Review, Channels, Add, Blocked words, Daily watch time, Share, Look,
  // YouTube API key, Save or restore, About). Under 600 wide one page at a
  // time; from 600 the list on the left and the page on the right.
  // Everything here runs only while gate === 'PARENT'.
  // ======================================================================

  function getKey() {
    try { var k = readRaw(K_KEY); return (typeof k === 'string' && /^[A-Za-z0-9_-]{20,120}$/.test(k)) ? k : null; }
    catch (e) { return null; }
  }
  var api = new Y.YouTubeApi(getKey);

  // The open page is only what the screen shows. It is never saved, and leaving Parent Mode forgets it.
  var page = null, lastShown = null, reviewTab = 'WAITING';
  var busy2 = false, busyWhat = '', message = null, messageBad = false, messageField = null, lastStep = null, previewing = false;
  var shownChannel = null, results = [], morePlaylist = null, moreToken = null, resultsFrom = '';

  /** A message for the parent. A problem that belongs to a text box is shown under that box (field = the id of its wrapper). */
  function say(text, bad, field) { message = text; messageBad = !!bad; messageField = (bad && field) || null; }
  function inParent() { return gate === 'PARENT'; }

  /** A change to the list. A failed save is reported, never hidden. */
  function act(fn) {
    if (!inParent()) return;
    try { message = null; fn(); } catch (e) { say(e && e.message ? e.message : 'Something went wrong.', true); }
    renderParent();
  }
  /** A request to YouTube. One at a time. `what` names the button that shows the waiting sign. */
  function work(fn, what) {
    if (!inParent() || busy2) return Promise.resolve();
    busy2 = true; busyWhat = what || ''; message = null; renderParent();
    return Promise.resolve().then(fn).catch(function (e) {
      // api.js still names the old "Settings" page; the key now has its own page.
      var text = (e && e.message ? e.message : 'Something went wrong.').replace(/ in Settings\.$/, ' on the page "YouTube API key".');
      say(text, true, what === 'link' ? 'f-link' : what === 'key' ? 'f-key' : null);
    }).then(function () { busy2 = false; busyWhat = ''; if (inParent()) renderParent(); });
  }

  // ---- small builders ----
  function btn(cls, label, onClick, opts) {
    opts = opts || {};
    var b = el('button', cls, label);
    b.type = 'button';
    if (opts.disabled || !onClick) b.disabled = true; else b.addEventListener('click', onClick);
    if (opts.tag) b.setAttribute('data-act', opts.tag);
    if (opts.pressed !== undefined) b.setAttribute('aria-pressed', opts.pressed ? 'true' : 'false');
    if (opts.label) b.setAttribute('aria-label', opts.label);
    return b;
  }
  /** One thing a row can do: a word button, an entry behind the three dots, and a button under "Watch". */
  function A(label, kind, tag, fn, disabled) { return { label: label, kind: kind, tag: tag, fn: fn, disabled: !!disabled }; }
  function actionBtn(a) { return btn('sbtn ' + (a.kind || ''), a.label, a.disabled ? null : a.fn, { tag: a.tag, disabled: a.disabled }); }
  function two(a, b) {
    var t = el('div', 'two');
    t.appendChild(el('div', 'a', a));
    if (b) t.appendChild(el('div', 'b', b));
    return t;
  }
  function headingLevel() { return isWide() ? '3' : '2'; }
  function label(text) { var h = el('h3', 'pm-label', text); h.setAttribute('aria-level', headingLevel()); return h; }
  /** A button that shows a turning sign and other words while Poppy waits for an answer. */
  function waitBtn(b, text, waitText, waiting) {
    b.textContent = '';
    if (waiting) b.appendChild(icon('spin', 'spin'));
    b.appendChild(document.createTextNode(waiting ? waitText : text));
  }
  function emptyState(ic, title, text) {
    var box = el('div', 'emptystate'), bd = el('span', 'badge huge');
    bd.appendChild(icon(ic)); box.appendChild(bd);
    box.appendChild(el('div', 'et', title)); box.appendChild(el('div', 'ex', text));
    return box;
  }
  function smallPicture(id) {
    var img = el('img', 'thumb'); img.alt = ''; img.draggable = false; img.loading = 'lazy'; img.decoding = 'async';
    if (isVideoId(id)) img.src = 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg';
    return img;
  }
  /** A channel picture address is used only if it is one of YouTube's picture hosts. */
  function facePicture(url) {
    var img = el('img', 'face'); img.alt = ''; img.draggable = false; img.loading = 'lazy'; img.decoding = 'async';
    if (typeof url === 'string' && /^https:\/\/(yt3\.ggpht\.com|yt3\.googleusercontent\.com)\//.test(url)) img.src = url;
    return img;
  }
  function lengthText(seconds) {
    var s = R.cleanSeconds(seconds);
    if (!(s > 0)) return '';
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = ('0' + (s % 60)).slice(-2);
    return h ? h + ':' + ('0' + m).slice(-2) + ':' + x : m + ':' + x;
  }
  /**
   * One video in Parent Mode. Names are shown as YouTube gave them (textContent, never as HTML).
   * `primary` are word buttons; `extra` and "Watch" are behind the three dots.
   */
  function videoRow(v, sub, note, primary, extra) {
    var id = v.id, title = v.title || id;
    var row = el('div', 'vrow'); row.setAttribute('data-video', id);
    var line = [sub || '', lengthText(v.seconds)].filter(function (x) { return !!x; }).join(' \u00B7 ');
    var top = el('div', 'vtop'), words = two(title, line);
    if (note) words.appendChild(el('div', 'rnote', note));
    top.appendChild(smallPicture(id)); top.appendChild(words);
    var all = primary.concat(extra), menu = extra.slice();
    if (isVideoId(id)) menu.unshift(A('Watch', 'neutral', 'watch', function () { watch(id, title, line, all); }));
    if (menu.length) {
      var m = btn('morebtn', undefined, function () { askMenu(title, menu); }, { tag: 'more', label: 'More for "' + title + '": ' + menu.map(function (a) { return a.label.toLowerCase(); }).join(', ') });
      m.appendChild(icon('dots', 'heavy')); top.appendChild(m);
    }
    row.appendChild(top);
    if (primary.length) { var bs = el('div', 'vbtns'); primary.forEach(function (a) { bs.appendChild(actionBtn(a)); }); row.appendChild(bs); }
    return row;
  }

  // ---- "Watch": the parent looks at a video. It need NOT be approved, so
  // this must only ever run in Parent Mode. Same player, same guards.
  // The buttons under it are the same things the video's row can do.
  function watch(id, title, line, actions) {
    if (!inParent() || !isVideoId(id)) return;
    previewing = true;
    $('preview-title').textContent = title;
    $('preview-sub').textContent = line || '';
    var box = $('preview-actions'); box.textContent = '';
    (actions || []).forEach(function (a) {
      if (a.disabled || !a.fn) return;
      box.appendChild(btn('btn ' + (a.kind === 'fill' ? 'fill' : a.kind === 'danger' ? 'danger' : ''), a.label, function () { endWatch(); a.fn(); }, { tag: a.tag }));
    });
    show('preview');
    mount($('preview-stage'), id, function () { return gate === 'PARENT' && previewing; }, endWatch);
  }
  function endWatch() { previewing = false; closePlayer(); if (inParent()) { show('parent'); renderParent(); } else route(); }
  $('preview-back').addEventListener('click', endWatch);

  // ---- question box (a sheet), also used for the "more" list of a video ----
  var askYes = null, askOpener = null;
  function closeAsk() {
    var was = !$('ask').hidden;
    askYes = null; $('ask').hidden = true; $('ask-items').textContent = '';
    var back = askOpener; askOpener = null;
    if (was && back && document.contains(back)) { try { back.focus(); } catch (e) {} }
  }
  function openSheet() {
    if ($('ask').hidden) askOpener = document.activeElement;
    $('ask').hidden = false;
    $('ask-box').scrollTop = 0;
    try { $('ask-box').focus(); } catch (e) {}
  }
  function ask(title, text, yesLabel, danger, onYes, ic) {
    if (!inParent()) return;
    pendingImportAsked = false;
    $('ask-title').textContent = title; $('ask-text').textContent = text;
    var bd = $('ask-badge'); bd.hidden = false; bd.className = danger ? 'badge big red' : 'badge big'; bd.textContent = ''; bd.appendChild(icon(ic || (danger ? 'trash' : 'check')));
    $('ask-items').hidden = true; $('ask-items').textContent = '';
    $('ask-yes').hidden = false; $('ask-yes').textContent = yesLabel; $('ask-yes').className = danger ? 'sheetbtn danger' : 'sheetbtn';
    askYes = onYes; openSheet();
  }
  /** The list behind a row's three dots. */
  function askMenu(title, items) {
    if (!inParent()) return;
    pendingImportAsked = false;
    $('ask-title').textContent = title; $('ask-text').textContent = '';
    $('ask-badge').hidden = true; $('ask-yes').hidden = true; askYes = null;
    var box = $('ask-items'); box.textContent = ''; box.hidden = false;
    items.forEach(function (a) {
      box.appendChild(btn('sheetbtn ' + (a.kind === 'danger' ? 'danger' : 'tonal'), a.label, function () { closeAsk(); if (inParent() && a.fn) a.fn(); }, { tag: a.tag, disabled: a.disabled }));
    });
    openSheet();
  }
  $('ask-no').addEventListener('click', closeAsk);
  $('ask-yes').addEventListener('click', function () { var f = askYes; closeAsk(); if (f && inParent()) f(); });
  // A tap beside the box and the Escape key mean "Cancel". The Tab key stays inside the box.
  $('ask').addEventListener('click', function (e) { if (e.target === $('ask')) $('ask-no').click(); });
  document.addEventListener('keydown', function (e) {
    if ($('ask').hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); $('ask-no').click(); return; }
    if (e.key !== 'Tab') return;
    var f = $('ask-box').querySelectorAll('button:not([disabled]):not([hidden])');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || at === $('ask-box'))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    else if (!$('ask-box').contains(at)) { e.preventDefault(); first.focus(); }
  });

  // ---- Review ----
  function step(s) { lastStep = s; }
  function reviewGroups() {
    var groups = { WAITING: [], SHOWN: [], HIDDEN: [], BLOCKED: [], CANNOT: [] };
    library.videos.forEach(function (v) {
      var d = library.decide(v);
      if (d === 'WAITING') groups.WAITING.push(v);
      else if (R.isVisible(d)) groups.SHOWN.push([v, d]);
      else if (d === 'HIDDEN') groups.HIDDEN.push(v);
      else if (d === 'CANNOT_CHECK') groups.CANNOT.push(v);
      else groups.BLOCKED.push([v, d]);
    });
    var saved = {}; library.videos.forEach(function (v) { saved[v.id] = true; });
    groups.ONLY = library.blockedIds.filter(function (id) { return !saved[id]; });
    return groups;
  }
  var REVIEW_TABS = [['WAITING', 'To review'], ['SHOWN', 'Showing'], ['HIDDEN', 'Hidden'], ['BLOCKED', 'Blocked'], ['CANNOT', 'Not checked']];
  function renderReview() {
    var groups = reviewGroups();
    var counts = { WAITING: groups.WAITING.length, SHOWN: groups.SHOWN.length, HIDDEN: groups.HIDDEN.length, BLOCKED: groups.BLOCKED.length + groups.ONLY.length, CANNOT: groups.CANNOT.length };
    if (!Object.prototype.hasOwnProperty.call(counts, reviewTab) || (reviewTab === 'CANNOT' && !counts.CANNOT)) reviewTab = 'WAITING';
    var seg = $('review-seg'); seg.textContent = '';
    REVIEW_TABS.forEach(function (t) {
      if (t[0] === 'CANNOT' && !counts.CANNOT) return;          // this part only exists while it holds something
      var b = btn('', t[1] + ' ' + counts[t[0]], function () { if (!inParent()) return; reviewTab = t[0]; message = null; renderParent(); $('pm-body').scrollTop = 0; }, { pressed: reviewTab === t[0] });
      b.setAttribute('data-seg', t[0]); seg.appendChild(b);
    });

    var box = $('review-list'); box.textContent = '';
    var approve = function (id) { return A('Approve', 'fill', 'approve', function () { act(function () { step(library.approveSaved(id)); }); }); };
    var hide = function (id) { return A('Hide', 'neut', 'hide', function () { act(function () { step(library.hide(id)); }); }); };
    var block = function (id) { return A('Block', 'danger', 'block', function () { act(function () { step(library.block(id)); }); }); };
    var unblock = function (id) { return A('Unblock', '', 'unblock', function () { act(function () { step(library.unblock(id)); }); }); };
    var n = counts[reviewTab], panel = el('div', 'panel');
    var head = function (one, many) { box.appendChild(el('div', 'listhead', n === 1 ? one : n + many)); };

    if (reviewTab === 'WAITING') {
      if (!n) {
        var empty = emptyState('check', 'Nothing to review', 'New uploads from your channels appear here after the daily check.');
        var again = btn('btn', '', checkNow, { tag: 'check-now', disabled: busy2 || !getKey() || !library.channels.length });
        waitBtn(again, 'Check now', 'Checking\u2026', busyWhat === 'check');
        empty.appendChild(again); box.appendChild(empty);
      } else head('1 video is waiting', ' videos are waiting');
      groups.WAITING.forEach(function (v) { panel.appendChild(videoRow(v, v.channelTitle, null, [approve(v.id), hide(v.id)], [block(v.id)])); });
    } else if (reviewTab === 'SHOWN') {
      if (!n) box.appendChild(emptyState('r', 'Nothing is showing', 'No video is shown to the child yet.'));
      else head('1 video is showing in Child Mode', ' videos are showing in Child Mode');
      groups.SHOWN.forEach(function (p) {
        var v = p[0];
        panel.appendChild(videoRow(v, v.channelTitle + (p[1] === 'SHOWN_BY_CHANNEL' ? ' \u00B7 shown because its channel is "Allow all"' : ''), null, [hide(v.id)], [block(v.id)]));
      });
    } else if (reviewTab === 'HIDDEN') {
      if (!n) box.appendChild(emptyState('check', 'Nothing is hidden', 'A video you hide is listed here. "Approve" brings it back.'));
      else head('1 video is hidden', ' videos are hidden');
      groups.HIDDEN.forEach(function (v) { panel.appendChild(videoRow(v, v.channelTitle, null, [approve(v.id)], [block(v.id)])); });
    } else if (reviewTab === 'BLOCKED') {
      if (!n) box.appendChild(emptyState('w', 'Nothing is blocked', 'A video you block, or one that a blocked word hides, is listed here.'));
      else head('1 video is blocked', ' videos are blocked');
      groups.BLOCKED.forEach(function (p) {
        var v = p[0], byWord = p[1] === 'BLOCKED_WORD';
        var word = byWord ? R.blockedWordIn(v.title, library.blockedWords) : null;
        panel.appendChild(videoRow(v, v.channelTitle, byWord ? 'Blocked by the word "' + word + '" (Blocked words)' : null, byWord ? [] : [unblock(v.id)], []));
      });
      groups.ONLY.forEach(function (id) { panel.appendChild(videoRow({ id: id, title: id }, '', null, [unblock(id)], [])); });
    } else {
      head('1 video cannot be checked', ' videos cannot be checked');
      box.appendChild(el('p', 'hint tight', 'Poppy could not confirm these with YouTube in the last 30 days, so they are hidden. Tap "Check now" in Channels.'));
      groups.CANNOT.forEach(function (v) { panel.appendChild(videoRow(v, v.channelTitle, 'Hidden until YouTube can be asked again', [block(v.id)], [])); });
    }
    box.appendChild(panel);
  }

  // ---- Channels ----
  /** Asks YouTube for what is not known yet about saved videos: the "Made for Kids" mark and the length. A Short leaves the list. */
  function lookUpKids() {
    var ids = library.factsUnknownIds();
    if (!ids.length || !getKey()) return Promise.resolve();
    return api.videos(ids).then(function (found) { library.applyVideoRefresh(ids, found); }).catch(function () { /* try again next time */ });
  }
  function shortsNote(n, blocked) {
    return (n === 0 ? '' : n === 1 ? ' 1 Short was left out.' : ' ' + n + ' Shorts were left out.') +
      (!blocked ? '' : blocked === 1 ? ' 1 video that cannot play outside YouTube was left out.' : ' ' + blocked + ' videos that cannot play outside YouTube were left out.');
  }
  /** A channel's Shorts (from its own Shorts list), remembered for 10 minutes so a few taps do not ask again. */
  var shortsMemo = {};
  function shortsOf(channelId) {
    var m = shortsMemo['c:' + channelId];
    if (m && Date.now() - m.at < 10 * 60 * 1000) return Promise.resolve(m.ids);
    return api.shortIds(channelId).then(function (ids) { shortsMemo['c:' + channelId] = { at: Date.now(), ids: ids }; return ids; });
  }
  function channelIdOfUploads(uploadsId) { for (var i = 0; i < library.channels.length; i++) if (library.channels[i].uploadsId === uploadsId) return library.channels[i].id; return ''; }
  /**
   * Goes through the WHOLE saved list: asks YouTube about every video again (name, length, whether it
   * may play outside YouTube) and reads each channel's Shorts list. Shorts and videos that cannot
   * play leave the list. A failure changes nothing more and is tried again next time.
   */
  var SWEEP_ROUND = 1;
  function sweep() {
    if (!getKey()) return Promise.resolve();
    var ids = library.videos.map(function (v) { return v.id; });
    return Promise.resolve()
      .then(function () { return ids.length ? api.videos(ids).then(function (f) { library.applyVideoRefresh(ids, f); }) : null; })
      .then(function () {
        var seen = {}, list = [];
        library.videos.forEach(function (v) { if (v.channelId && !seen['c:' + v.channelId]) { seen['c:' + v.channelId] = true; list.push(v.channelId); } });
        return list.reduce(function (p, ch) { return p.then(function () { return shortsOf(ch); }).then(function (set) { library.removeIds(set); }); }, Promise.resolve());
      })
      .then(function () { library.markSwept(SWEEP_ROUND); })
      .catch(function () { /* try again next time */ });
  }
  /**
   * One page (up to 50) of a channel's uploads, ready for Review: only videos not in the list yet,
   * each asked from YouTube once more for its length and "Made for Kids" mark, Shorts left out.
   * If YouTube cannot be asked, this fails and nothing is added.
   */
  function freshUploads(uploadsId, pageToken, channelId) {
    channelId = channelId || channelIdOfUploads(uploadsId);
    return api.playlistItems(uploadsId, pageToken).then(function (page) {
      var fresh = page.videos.filter(function (v) { return !library.has(v.id); });
      if (!fresh.length) return { videos: [], shorts: 0, blocked: 0, nextPageToken: page.nextPageToken };
      return shortsOf(channelId).then(function (shortSet) {
        return api.videos(fresh.map(function (v) { return v.id; })).then(function (found) {
          var shorts = 0, blocked = 0, keep = [];
          found.forEach(function (v) {
            if (shortSet['v:' + v.id] === true || R.isShort(v.seconds)) shorts++;
            else if (v.embed === 'NO') blocked++;
            else keep.push(v);
          });
          return { videos: keep, shorts: shorts, blocked: blocked, nextPageToken: page.nextPageToken };
        });
      });
    });
  }
  /** "Get 50 older videos": the next page of the channel's uploads, further back each time. */
  function getOlder(channel) {
    work(function () {
      // The first time, the newest page is read once more, only to learn where the next one starts.
      var start = channel.older ? Promise.resolve(channel.older) : api.playlistItems(channel.uploadsId).then(function (p) { return p.nextPageToken || 'END'; });
      return start.then(function (token) {
        if (token === 'END') { library.setOlder(channel.id, 'END'); say('"' + channel.title + '" has no older videos.'); return null; }
        return freshUploads(channel.uploadsId, token, channel.id).then(function (page) {
          var added = library.addPending(page.videos.filter(function (v) { return v.channelId === channel.id; }));
          library.setOlder(channel.id, page.nextPageToken || 'END');
          say((added === 0 ? 'No new videos in these 50.' : added === 1 ? '1 older video is waiting in Review.' : added + ' older videos are waiting in Review.') +
            shortsNote(page.shorts, page.blocked) + (page.nextPageToken ? (added === 0 ? ' Tap again to look further back.' : '') : ' That was the last of this channel.'));
        });
      });
    });
  }
  function refreshOld() {
    var limit = Date.now() - R.REFRESH_AFTER_MS;
    var oldV = library.videos.filter(function (v) { return v.refreshedAt < limit; }).map(function (v) { return v.id; });
    var oldC = library.channels.filter(function (c) { return c.refreshedAt < limit; }).map(function (c) { return c.id; });
    return Promise.resolve()
      .then(function () { return oldV.length ? api.videos(oldV).then(function (f) { library.applyVideoRefresh(oldV, f); }) : null; })
      .then(function () { return oldC.length ? api.channelsById(oldC).then(function (f) { library.applyChannelRefresh(oldC, f); }) : null; })
      .catch(function () { /* try again next time */ });
  }
  function fullCheck() {
    return refreshOld().then(sweep).then(function () { return L.checkUploads(library, function (uploadsId) { return freshUploads(uploadsId).then(function (p) { return p.videos; }); }); })
      .then(function (result) { return lookUpKids().then(function () { return result; }); });
  }
  function checkNow() {
    work(function () {
      return fullCheck().then(function (r) {
        var found = r.newVideos === 0 ? 'No new videos.' : r.newVideos === 1 ? '1 new video found.' : r.newVideos + ' new videos found.';
        if (r.complete) say('All channels checked. ' + found);
        else say(found + ' Could not check: ' + r.channelsFailed.join(', ') + '. Their new videos stay hidden until a check works.', true);
      });
    }, 'check');
  }
  $('check-now').addEventListener('click', checkNow);

  function renderChannels() {
    waitBtn($('check-now'), 'Check now', 'Checking\u2026', busyWhat === 'check');
    $('check-now').disabled = busy2 || !getKey() || !library.channels.length;
    $('last-check').textContent = library.lastCheckAt > 0
      ? 'Last full check: ' + new Date(library.lastCheckAt).toLocaleString() + '. Poppy also checks once a day while it is open.'
      : 'No full check yet. Poppy checks once a day while it is open.';
    var box = $('channel-list'); box.textContent = '';
    if (!library.channels.length) box.appendChild(emptyState('c', 'No channels yet', 'Add one in "Add a video or channel".'));
    library.channels.forEach(function (c) {
      var mine = library.videos.filter(function (v) { return v.channelId === c.id; });
      var waiting = mine.filter(function (v) { return library.decide(v) === 'WAITING'; });
      var card = el('div', 'panel chan'); card.setAttribute('data-channel', c.id);
      var top = el('div', 'chan-top');
      top.appendChild(facePicture(c.thumbUrl));
      top.appendChild(two(c.title, mine.length + (mine.length === 1 ? ' video saved, ' : ' videos saved, ') + waiting.length + ' waiting in Review'));
      card.appendChild(top);
      var modes = el('div', 'seg'); modes.setAttribute('role', 'group'); modes.setAttribute('aria-label', 'How new videos of "' + c.title + '" are handled');
      modes.appendChild(btn('', 'I review each', function () { act(function () { library.setChannelMode(c.id, 'REVIEW_EACH'); }); }, { pressed: c.mode === 'REVIEW_EACH', tag: 'review-each' }));
      modes.appendChild(btn('', 'Allow all', function () {
        if (c.mode === 'ALLOW_ALL') return;
        ask('Allow all videos of this channel?', 'Every video of "' + c.title + '" that is waiting, and every new one, is shown in Child Mode without you looking at it first. Hidden and blocked videos stay hidden.', 'Allow all', false,
          function () { act(function () { library.setChannelMode(c.id, 'ALLOW_ALL'); }); });
      }, { pressed: c.mode === 'ALLOW_ALL', tag: 'allow-all' }));
      card.appendChild(modes);
      var where = el('div', 'chan-where'); where.appendChild(el('span', 'sublabel', 'Start page button:'));
      var mineShelf = S.shelfIdFor(shelfData, c.id);
      shelfData.shelves.forEach(function (sh) {
        var b = btn('chip', sh.name, function () { saveShelves(S.assign(shelfData, c.id, sh.id)); }, { pressed: sh.id === mineShelf, tag: 'shelf' });
        b.setAttribute('data-shelf', sh.id); where.appendChild(b);
      });
      card.appendChild(where);
      var more = el('div', 'chan-more');
      more.appendChild(btn('sbtn', 'Approve all ' + waiting.length + ' waiting', function () {
        ask('Approve ' + waiting.length + ' videos?', 'All videos of "' + c.title + '" that are waiting in Review are shown in Child Mode. There is no Undo for this.', 'Approve all', false, function () {
          act(function () {
            library.videos.filter(function (v) { return v.channelId === c.id && library.decide(v) === 'WAITING'; }).forEach(function (v) { library.approveSaved(v.id); });
            lastStep = null;
          });
        });
      }, { disabled: !waiting.length, tag: 'approve-all' }));
      var end = c.older === 'END';
      more.appendChild(btn('sbtn neut', end ? 'No older videos' : 'Get 50 older videos', end ? null : function () { getOlder(c); },
        { disabled: end || busy2 || !getKey(), tag: 'older' }));
      more.appendChild(btn('sbtn danger right', 'Remove', function () {
        var mine = library.videos.filter(function (v) { return v.channelId === c.id; });
        var showing = mine.filter(function (v) { return v.status === 'APPROVED'; }).length;
        ask('Remove this channel?', '"' + c.title + '" and ALL its videos are removed from Poppy: ' + mine.length + (mine.length === 1 ? ' video' : ' videos') +
          (showing ? ', ' + showing + ' of them approved by you' : '') + '. A video you still want can be added again with its link.', 'Remove', true,
          function () { act(function () { library.removeChannel(c.id); lastStep = null; }); });
      }, { tag: 'remove-channel', label: 'Remove the channel "' + c.title + '"' }));
      card.appendChild(more);
      box.appendChild(card);
    });
    // Videos that belong to no channel in the list: left over from a channel removed earlier, or added by their own link.
    var loose = library.withoutChannel();
    if (loose.length) {
      var shown = loose.filter(function (v) { return v.status === 'APPROVED'; }).length;
      var count = loose.length + (loose.length === 1 ? ' video' : ' videos');
      box.appendChild(label('Videos without a channel \u00B7 ' + loose.length));
      var lp = el('div', 'panel'), lr = el('div', 'prow');
      lr.appendChild(two('Left over from a channel you removed earlier, or added by ' + (loose.length === 1 ? 'its' : 'their') + ' own link',
        (shown ? shown + ' of them approved by you. ' : '') + 'You find ' + (loose.length === 1 ? 'it' : 'them') + ' in Review.'));
      lr.appendChild(btn('sbtn danger', 'Remove ' + loose.length, function () {
        ask('Remove these videos?', count + ' that belong to no channel in your list ' + (loose.length === 1 ? 'is' : 'are') + ' removed from Poppy' + (shown ? ', ' + shown + ' of them approved by you' : '') +
          '. This includes videos you added yourself by their link. Blocked videos stay blocked. A video you still want can be added again.', 'Remove', true,
          function () { act(function () { library.removeWithoutChannel(); lastStep = null; }); });
      }, { tag: 'remove-loose', label: 'Remove ' + count + ' without a channel' }));
      lp.appendChild(lr); box.appendChild(lp);
    }
  }

  // ---- Add ----
  function searchesToday() {
    try { var c = JSON.parse(readRaw(K_SEARCH) || 'null'); return (c && c.day === R.pacificDay(Date.now()) && Number.isInteger(c.count) && c.count >= 0) ? c.count : 0; }
    catch (e) { return 0; }
  }
  function countSearch() { write(K_SEARCH, JSON.stringify({ day: R.pacificDay(Date.now()), count: searchesToday() + 1 })); }
  function clearResults() { shownChannel = null; results = []; morePlaylist = null; moreToken = null; }
  function showPage(playlistId, page) { results = results.concat(page.videos); morePlaylist = playlistId; moreToken = page.nextPageToken; }
  function showChannel(channel) {
    if (!channel) { say('YouTube could not find that channel.', true); return null; }
    shownChannel = channel;
    // The channel's videos come from its uploads playlist (playlistItems.list), never from search.
    return api.playlistItems(channel.uploadsId).then(function (p) { showPage(channel.uploadsId, p); });
  }
  /** The parent pasted a link and pressed "Open link". No search.list is used here. */
  function openLink() {
    var link = R.parsePastedLink($('add-link').value);
    work(function () {
      clearResults(); resultsFrom = 'link';
      if (link === null) { say('That is not a YouTube link.', true, 'f-link'); return null; }
      if (link.kind === 'unsupported') { say('Poppy cannot use this kind of link. Paste a video link, a playlist link, or a channel link with @name. Or use Search.', true, 'f-link'); return null; }
      if (link.kind === 'video') return api.videos([link.value]).then(function (v) { results = v; if (!v.length) say('YouTube could not find that video.', true, 'f-link'); });
      if (link.kind === 'playlist') return api.playlistItems(link.value).then(function (p) { showPage(link.value, p); if (!results.length) say('That playlist has no videos Poppy can use.', true, 'f-link'); });
      if (link.kind === 'channelId') return api.channelsById([link.value]).then(function (l) { return showChannel(l[0] || null); });
      if (link.kind === 'handle') return api.channelByHandle(link.value).then(showChannel);
      return api.channelByUsername(link.value).then(showChannel);
    }, 'link');
  }
  /** Runs ONLY when the parent presses the Search button. */
  function search() {
    var words = $('add-text').value.trim();
    if (!words) return;
    work(function () {
      clearResults(); resultsFrom = 'search';
      countSearch();
      return api.search(words).then(function (v) { results = v; if (!v.length) say('No videos found.'); });
    }, 'search');
  }
  function loadMore() {
    if (!morePlaylist || !moreToken) return;
    var pl = morePlaylist, tk = moreToken;
    work(function () { return api.playlistItems(pl, tk).then(function (p) { showPage(pl, p); }); });
  }
  /** "Add video" = approved at once. Then its "Made for Kids" mark is looked up (search does not give it). */
  // Its length is asked first (search and channel pages do not give it): a Short is refused.
  var SHORT_REFUSED = 'This is a Short. Poppy does not add Shorts.';
  var BLOCKED_REFUSED = 'The owner of this video does not allow it to play outside YouTube, so it cannot play in Poppy.';
  function addVideo(info) {
    // A refusal belongs to the link box when the video came from a pasted link.
    var where = resultsFrom === 'link' ? 'f-link' : null;
    if (R.isShort(info.seconds)) { say(SHORT_REFUSED, true, where); renderParent(); return; }
    work(function () {
      var known = (R.cleanSeconds(info.seconds) >= 0 && info.embed) ? Promise.resolve([info]) : api.videos([info.id]);
      return known.then(function (found) {
        var v = found[0];
        if (!v) { say('YouTube could not find that video.', true, where); return; }
        if (v.embed === 'NO') { say(BLOCKED_REFUSED, true, where); return; }
        if (R.isShort(v.seconds)) { say(SHORT_REFUSED, true, where); return; }
        return shortsOf(v.channelId).then(function (shortSet) {
          if (shortSet['v:' + v.id] === true || !library.approve(v)) { say(SHORT_REFUSED, true, where); return; }
          lastStep = null;
        });
      });
    });
  }
  /** Saves the channel as "I review each" and puts its latest uploads in Review. */
  function addChannel(channelId) {
    work(function () {
      var known = (shownChannel && shownChannel.id === channelId) ? Promise.resolve(shownChannel) : api.channelsById([channelId]).then(function (l) { return l[0] || null; });
      return known.then(function (info) {
        if (!info) throw new Y.ApiProblem('YouTube could not find that channel.');
        library.addChannel(info);
        return freshUploads(info.uploadsId, null, info.id).then(function (p) {
          var added = library.addPending(p.videos.filter(function (v) { return v.channelId === info.id; }));
          library.setOlder(info.id, p.nextPageToken || 'END');
          say('Channel added as "I review each". ' + added + ' of its newest videos are waiting in Review.' + shortsNote(p.shorts, p.blocked) +
            (p.nextPageToken ? ' For older ones: Channels > "Get 50 older videos".' : ''));
        });
      });
    });
  }
  $('add-search').addEventListener('click', search);
  $('add-open').addEventListener('click', openLink);
  $('add-more').addEventListener('click', loadMore);
  $('add-text').addEventListener('input', function () { renderAddButtons(); });
  $('add-link').addEventListener('input', function () { renderAddButtons(); });
  // Enter opens a link, but never searches by itself (searches are limited to 100 a day).
  $('add-link').addEventListener('keydown', function (e) { if (e.key === 'Enter' && R.parsePastedLink($('add-link').value) !== null && getKey() && !busy2) openLink(); });

  function renderAddButtons() {
    var ready = !!getKey() && !busy2;
    $('add-search').disabled = !ready || !$('add-text').value.trim();
    $('add-open').disabled = !ready || R.parsePastedLink($('add-link').value) === null;
    $('add-text').disabled = $('add-link').disabled = !getKey();
  }
  function renderAdd() {
    $('add-nokey').hidden = !!getKey();
    waitBtn($('add-open'), 'Open link', 'Opening\u2026', busyWhat === 'link');
    waitBtn($('add-search'), 'Search', 'Searching\u2026', busyWhat === 'search');
    renderAddButtons();
    $('search-count').textContent = 'Searches used today: ' + searchesToday() + ' of ' + R.DAILY_SEARCHES + ' (YouTube\'s daily allowance).';
    var cbox = $('add-channel'); cbox.textContent = '';
    if (shownChannel) {
      var c = shownChannel, cp = el('div', 'panel'), row = el('div', 'prow'); row.setAttribute('data-found-channel', c.id);
      row.appendChild(facePicture(c.thumbUrl)); row.appendChild(two(c.title, 'Channel'));
      row.appendChild(library.hasChannel(c.id) ? btn('sbtn', 'Channel added \u2713', null, { disabled: true }) : btn('sbtn fill', 'Add channel', function () { addChannel(c.id); }, { disabled: busy2, tag: 'add-channel' }));
      cbox.appendChild(label('Channel')); cp.appendChild(row); cbox.appendChild(cp);
    }
    var box = $('add-results'); box.textContent = '';
    if (busyWhat === 'link' || busyWhat === 'search') {
      // waiting for YouTube: grey rows in the place of the results
      var wait = el('div', 'panel'); wait.setAttribute('role', 'status'); wait.setAttribute('aria-label', 'Loading results');
      for (var k = 0; k < 2; k++) {
        var sk = el('div', 'skel'), l = el('div', 'l');
        sk.appendChild(el('i', 'p')); l.appendChild(el('i')); l.appendChild(el('i')); sk.appendChild(l); wait.appendChild(sk);
      }
      box.appendChild(label('Results')); box.appendChild(wait);
    } else if (results.length) {
      var panel = el('div', 'panel');
      results.forEach(function (info) {
        var bs = [];
        if (library.isBlocked(info.id, info.title)) bs.push(A('Blocked', 'neut', '', null, true));
        else if (library.statusOf(info.id) === 'APPROVED') bs.push(A('Video added \u2713', 'neut', '', null, true));
        else bs.push(A('Add video', 'fill', 'add-video', function () { addVideo(info); }));
        if (info.channelId) {
          if (library.hasChannel(info.channelId)) bs.push(A('Channel added \u2713', 'neut', '', null, true));
          else bs.push(A('Add channel', 'neut', 'add-channel', function () { addChannel(info.channelId); }, busy2));
        }
        panel.appendChild(videoRow(info, info.channelTitle, null, bs, []));
      });
      box.appendChild(label('Results')); box.appendChild(panel);
    }
    $('add-more').hidden = !moreToken; $('add-more').disabled = busy2;
  }

  // ---- YouTube API key ----
  $('key-site').textContent = location.origin + '/*';
  $('key-save').addEventListener('click', function () {
    var k = $('key-text').value.trim();
    if (!/^[A-Za-z0-9_-]{20,120}$/.test(k)) { say('That does not look like an API key. Copy the whole key (it starts with AIza).', true, 'f-key'); renderParent(); return; }
    // The key is tested with one request and saved only if YouTube accepts it.
    work(function () {
      return api.testKey(k).then(function () {
        write(K_KEY, k); $('key-text').value = '';
        say('Key works. It is saved in this browser on this phone.');
      });
    }, 'key');
  });
  $('key-remove').addEventListener('click', function () {
    ask('Remove the API key?', 'Poppy can then no longer search, add videos or check channels until you enter a key again. Your saved list stays.', 'Remove key', true, function () {
      try { localStorage.removeItem(K_KEY); say('Key removed.'); } catch (e) { say('Poppy could not remove the key.', true); }
      clearResults(); renderParent();
    });
  });
  function renderKey() {
    var has = !!getKey();
    $('key-dot').className = has ? 'okdot' : 'okdot none';
    $('key-state').textContent = has ? 'A key is saved' : 'No key saved yet';
    $('key-state2').textContent = has ? 'In this browser. To change it, paste the new one and tap "Test and save".' : 'Make a key in Google Cloud that is limited to this website, then paste it below.';
    $('key-label').textContent = has ? 'New key' : 'Your key';
    waitBtn($('key-save'), 'Test and save', 'Testing\u2026', busyWhat === 'key');
    $('key-save').disabled = busy2; $('key-remove').hidden = !has; $('key-remove').disabled = busy2;
  }

  // ---- Blocked words ----
  $('word-add').addEventListener('click', function () {
    var raw = $('word-text').value;
    act(function () {
      if (library.addBlockedWord(raw)) $('word-text').value = '';
      else say(R.cleanWord(raw) ? 'That word is already blocked.' : 'A blocked word needs at least 2 letters.', true, 'f-word');
    });
  });
  function renderWords() {
    var box = $('word-list'); box.textContent = '';
    if (!library.blockedWords.length) return;
    var panel = el('div', 'panel');
    library.blockedWords.forEach(function (w) {
      var row = el('div', 'prow'); row.setAttribute('data-word', w);
      row.appendChild(two(w));
      row.appendChild(btn('sbtn danger', 'Remove', function () { act(function () { library.removeBlockedWord(w); }); }, { tag: 'remove-word', label: 'Remove the blocked word "' + w + '"' }));
      panel.appendChild(row);
    });
    box.appendChild(label('Blocked \u00B7 ' + library.blockedWords.length)); box.appendChild(panel);
  }

  // ---- Look of Child Mode > Start page buttons: the parent's own buttons ----
  var editing = null;   // null, or { id: null for a new button, icon, tint }
  /** Saves the buttons. A failed save is reported and the old buttons stay. */
  function saveShelves(next) {
    if (!inParent()) return;
    if (next !== shelfData) {
      try { write(K_SHELVES, S.toJson(next)); shelfData = next; message = null; }
      catch (e) { shelfData = readShelves(); say('Poppy could not save the buttons.', true); }
    }
    renderParent();
  }
  function homeShelfName() { return shelfData.shelves.filter(function (x) { return x.id === S.HOME_ID; })[0].name; }
  function askRemoveShelf(sh) {
    ask('Remove this button?', 'The button "' + sh.name + '" is removed. Its channels and their videos move to "' + homeShelfName() + '". No video is removed.', 'Remove', true,
      function () { if (editing && editing.id === sh.id) { editing = null; if (page === 'shelf') page = 'look'; } saveShelves(S.remove(shelfData, sh.id)); });
  }
  /** The editor is its own page; "Back", "Cancel" and "Save" return to "Look of Child Mode". */
  function openEditor(shelf) {
    if (!inParent()) return;
    editing = shelf ? { id: shelf.id, icon: shelf.icon, tint: shelf.tint } : { id: null, icon: 'STAR', tint: 'PEACH' };
    $('shelf-text').value = shelf ? shelf.name : '';
    message = null; page = 'shelf'; renderParent();
  }
  function closeEditor() { editing = null; if (page === 'shelf') page = 'look'; }
  $('shelf-add').addEventListener('click', function () { openEditor(null); });
  $('shelf-cancel').addEventListener('click', function () { closeEditor(); message = null; renderParent(); });
  $('shelf-save').addEventListener('click', function () {
    if (!inParent() || !editing) return;
    var name = $('shelf-text').value;
    if (S.cleanName(name) === null) { say('Give the button a name.', true, 'f-shelf'); renderParent(); return; }
    var e = editing; closeEditor();
    saveShelves(e.id === null ? S.add(shelfData, name, e.icon, e.tint) : S.edit(shelfData, e.id, name, e.icon, e.tint));
  });
  $('shelf-remove').addEventListener('click', function () {
    if (!inParent() || !editing || editing.id === null || editing.id === S.HOME_ID) return;
    var sh = shelfData.shelves.filter(function (x) { return x.id === editing.id; })[0];
    if (sh) askRemoveShelf(sh);
  });
  function renderShelfList() {
    var box = $('shelf-list'); box.textContent = '';
    shelfData.shelves.forEach(function (sh) {
      var row = el('div', 'prow'); row.setAttribute('data-shelf', sh.id);
      var mini = el('span', 'mini tint-' + sh.tint); mini.appendChild(shelfPicture(sh.icon));
      row.appendChild(mini); row.appendChild(two(sh.name, S.ICON_LABELS[sh.icon] + ' \u00B7 ' + S.TINT_LABELS[sh.tint].toLowerCase()));
      row.appendChild(btn('sbtn neut', 'Change', function () { openEditor(sh); }, { tag: 'shelf-change', label: 'Change the button "' + sh.name + '"' }));
      if (sh.id !== S.HOME_ID) row.appendChild(btn('sbtn danger', 'Remove', function () { askRemoveShelf(sh); }, { tag: 'shelf-remove', label: 'Remove the button "' + sh.name + '"' }));
      box.appendChild(row);
    });
    var full = shelfData.shelves.length >= S.MAX_SHELVES;
    $('shelf-add').disabled = full;
    $('shelf-add').textContent = full ? 'Add a button (8 is the most)' : 'Add a button';
  }
  function renderShelfEditor() {
    if (!editing) return;
    var icons = $('shelf-icons'); icons.textContent = '';
    S.ICONS.forEach(function (ic) {
      var b = btn('picki', undefined, function () { if (editing) { editing.icon = ic; renderParent(); } }, { pressed: editing.icon === ic, label: S.ICON_LABELS[ic] });
      b.setAttribute('data-icon', ic); b.appendChild(shelfPicture(ic));
      icons.appendChild(b);
    });
    var tints = $('shelf-tints'); tints.textContent = '';
    S.TINTS.forEach(function (t) {
      var b = btn('pickc tint-' + t, undefined, function () { if (editing) { editing.tint = t; renderParent(); } }, { pressed: editing.tint === t, label: S.TINT_LABELS[t] });
      b.setAttribute('data-tint', t);
      tints.appendChild(b);
    });
    $('shelf-remove').hidden = editing.id === null || editing.id === S.HOME_ID;
  }

  // ---- Daily watch time, history ----
  function changeLimit(to) {
    if (!inParent()) return;
    try { var t = readOwnTime(); t.limit = T.cleanLimit(to); writeTime(t); message = null; } catch (e) { say('Poppy could not save the limit.', true); }
    renderParent();
  }
  $('limit-less').addEventListener('click', function () { changeLimit(readTime().limit - T.STEP_MINUTES); });
  $('limit-more').addEventListener('click', function () { changeLimit(readTime().limit + T.STEP_MINUTES); });
  $('limit-none').addEventListener('click', function () { changeLimit(T.NO_LIMIT); });
  // The same as "+15 minutes" behind the lock of "Time is up": for today only.
  $('limit-add15').addEventListener('click', function () {
    if (!inParent()) return;
    try {
      var t = readOwnTime();
      if (!t.limit) return;
      t.day = T.addExtra(t.day, 15); writeTime(t); say('15 minutes added for today.');
    } catch (e) { say('Poppy could not save the time.', true); }
    renderParent();
  });
  $('history-clear').addEventListener('click', function () {
    ask('Clear the watch history?', 'All rows of the watch history are deleted. This cannot be undone. The watch time of today stays.', 'Clear history', true,
      function () { try { write(K_HISTORY, '[]'); say('History cleared.'); } catch (e) { say('Poppy could not clear the history.', true); } renderParent(); });
  });
  function renderTime() {
    var t = readTime();
    $('limit-num').textContent = t.limit ? String(t.limit) : 'No limit';
    $('limit-unit').textContent = t.limit ? 'minutes a day' : 'Videos can be watched all day';
    $('limit-less').disabled = t.limit <= T.NO_LIMIT; $('limit-more').disabled = t.limit >= T.MAX_LIMIT_MINUTES; $('limit-none').disabled = t.limit === T.NO_LIMIT;
    var today = 'Watched today: ' + minutesText(t.day.usedSeconds) + (t.day.extraMinutes ? '. Added for today: ' + t.day.extraMinutes + ' minutes.' : '.');
    $('limit-today').textContent = today;
    // The bar's width is set as a property from script (the page rules forbid style="" in the page, not this).
    var allowed = T.allowedSeconds(t.limit, t.day), part = t.limit && allowed > 0 ? Math.max(0, Math.min(1, t.day.usedSeconds / allowed)) : 0;
    $('limit-bar').hidden = !t.limit; $('limit-bar').setAttribute('aria-label', today + (t.limit ? ' Allowed today: ' + minutesText(allowed) + '.' : ''));
    $('limit-bar-fill').style.width = Math.round(part * 100) + '%';
    $('limit-add15').hidden = !t.limit;
    var rows = tidyHistory().slice().sort(function (a, b) { return b.startedAt - a.startedAt; });
    var box = $('history-list'); box.textContent = '';
    if (!rows.length) box.appendChild(el('p', 'hint', 'Nothing here.'));
    var titles = {}; library.videos.forEach(function (v) { titles[v.id] = v.title; });
    var panel = el('div', 'panel');
    rows.slice(0, 200).forEach(function (r) {
      var row = el('div', 'prow'); row.setAttribute('data-history', r.id);
      row.appendChild(smallPicture(r.id));
      row.appendChild(two(titles[r.id] || 'A video that is no longer in your list', new Date(r.startedAt).toLocaleString() + ' \u00B7 ' + (r.seconds < 60 ? r.seconds + ' seconds' : minutesText(r.seconds))));
      panel.appendChild(row);
    });
    box.appendChild(panel);
    $('history-clear').hidden = !rows.length;
  }

  // Save the list to a file. The file holds no key, no PIN, no watch time, no history.
  $('export-list').addEventListener('click', function () {
    if (!inParent()) return;
    var text, name = 'poppy-list-' + new Date().toLocaleDateString('en-CA') + '.json';
    try { text = library.exportJson(); } catch (e) { say('Poppy could not make the file.', true); renderParent(); return; }
    var done = function () { if (inParent()) { say('The list was handed to the phone as "' + name + '".'); renderParent(); } };
    try {
      var file = new File([text], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file] }).then(done, function () {});     // the phone's own "share / save to Files" sheet
        return;
      }
    } catch (e) {}
    try {
      var a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      done();
    } catch (e) { say('This browser could not save the file.', true); renderParent(); }
  });

  // Restore from a file. The file is only READ here; the list changes after
  // the parent says yes, in Parent Mode. If picking the file made Poppy go
  // back to Child Mode, the question waits (in memory only) for the next PIN.
  var pendingImport = null;
  $('import-list').addEventListener('click', function () { if (inParent()) { $('import-file').value = ''; $('import-file').click(); } });
  $('import-file').addEventListener('change', function () {
    var f = $('import-file').files && $('import-file').files[0];
    if (!f) return;
    var refuse = function () { pendingImport = null; if (inParent()) { say('That is not a Poppy list file, or it is damaged. Nothing was changed.', true); renderParent(); } };
    if (f.size > 5 * 1024 * 1024) { refuse(); return; }
    var reader = new FileReader();
    reader.onerror = refuse;
    reader.onload = function () {
      var backup = L.parseExport(typeof reader.result === 'string' ? reader.result : '', Date.now());
      if (!backup) { refuse(); return; }
      pendingImport = backup;
      if (inParent() && !$('parent').hidden) { closeEditor(); page = 'backup'; renderParent(); askImport(); }
    };
    reader.readAsText(f);
    try { $('import-file').value = ''; } catch (e) {}   // so the same file can be picked again later
  });
  function countText(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function askImport() {
    var b = pendingImport;
    if (!b || !inParent()) return;
    ask('Replace the list with this file?',
      'The file holds ' + countText(b.videos.length, 'video', 'videos') + ', ' + countText(b.channels.length, 'channel', 'channels') + ', ' +
      countText(b.blockedIds.length, 'blocked video', 'blocked videos') + ' and ' + countText(b.blockedWords.length, 'blocked word', 'blocked words') + '. ' +
      'Your list here (' + countText(library.videos.length, 'video', 'videos') + ', ' + countText(library.channels.length, 'channel', 'channels') + ', ' +
      countText(library.blockedIds.length, 'blocked video', 'blocked videos') + ', ' + countText(library.blockedWords.length, 'blocked word', 'blocked words') + ') is removed. ' +
      'Nothing from a file is approved: the child sees no video until Poppy has asked YouTube about them and you have approved them in Review.',
      'Replace the list', true, function () {
        pendingImport = null;
        try { library.replaceWith(b); } catch (e) { say(e.message, true); renderParent(); return; }
        lastStep = null; clearResults();
        if (!getKey()) { say('List replaced. Enter your API key: until Poppy has asked YouTube about the videos, they stay hidden.'); renderParent(); return; }
        work(function () {
          return refreshOld().then(lookUpKids).then(function () {
            var waiting = library.videos.filter(function (v) { return library.decide(v) === 'WAITING'; }).length;
            say('List replaced. ' + countText(waiting, 'video waits', 'videos wait') + ' in Review.');
          });
        });
      }, 'up');
    // "Cancel" forgets the file.
    pendingImportAsked = true;
  }
  var pendingImportAsked = false;
  $('ask-no').addEventListener('click', function () { if (pendingImportAsked) { pendingImport = null; pendingImportAsked = false; } });
  $('ask-yes').addEventListener('click', function () { pendingImportAsked = false; });

  // ---- Look of Child Mode: card look, start page look ----
  function chooser(boxId, names, current, key) {
    var box = $(boxId); box.textContent = '';
    Object.keys(names).forEach(function (k) {
      var b = btn('', names[k], function () {
        if (!inParent()) return;
        var next = { theme: look.theme, card: look.card, start: look.start }; next[key] = k;
        try { write(K_LOOK, JSON.stringify(next)); look = next; applyLook(); message = null; } catch (e) { say('Poppy could not save the look.', true); }
        renderParent();
      }, { pressed: current === k });
      b.setAttribute('data-' + key, k);
      box.appendChild(b);
    });
  }
  function renderLook() {
    chooser('card-list', CARD_NAMES, look.card, 'card');
    chooser('start-list', START_NAMES, look.start, 'start');
    renderShelfList();
  }

  // ======================================================================
  // Sharing step: one list for both phones. The rules are in share.js.
  // Nothing here runs unless the parent switched sharing on in Parent Mode.
  // ======================================================================
  var shareTick = 0, sharing = false, shareKeys = null, shareKeysFor = '', showSecret = false;
  /** { host, code } or null. Both are checked again every time they are read. */
  function shareConfig() {
    try {
      var o = JSON.parse(readRaw(K_SHARE) || 'null');
      var host = o && P.cleanHost(o.host), code = o && P.cleanCode(o.code);
      return host && code ? { host: host, code: code } : null;
    } catch (e) { return null; }
  }
  function deviceId() {
    var d = null; try { d = readRaw(K_DEVICE); } catch (e) {}
    if (typeof d === 'string' && /^[a-z0-9]{10}$/.test(d)) return d;
    var bytes = crypto.getRandomValues(new Uint8Array(10)), abc = 'abcdefghijklmnopqrstuvwxyz0123456789'; d = '';
    for (var i = 0; i < 10; i++) d += abc.charAt(bytes[i] % 36);
    write(K_DEVICE, d); return d;
  }
  function shareBase() { try { var t = readRaw(K_SHARE_BASE); return t ? P.parse(t, Date.now()) : null; } catch (e) { return null; } }
  /** This phone's own lists, as share.js wants them. */
  function shareLocal() {
    var t = readOwnTime();
    return { videos: library.videos, channels: library.channels, blockedIds: library.blockedIds, blockedWords: library.blockedWords,
      shelfData: shelfData, limit: t.limit, lastCheckAt: library.lastCheckAt, watch: { day: t.day.day, used: t.day.usedSeconds, extra: t.day.extraMinutes } };
  }
  function storeCall(cfg, box, method, body) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
    var opts = { method: method, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined };
    if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers = { 'Content-Type': 'application/json' }; }
    return fetch('https://' + cfg.host + '/boxes/' + box + '.json', opts).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'The store refused. The list may be too long for the store\'s rules, or the rules are wrong (FIREBASE-STEPS.txt).' : res.status === 404 ? 'No store at that address. Check the address.' : 'The store answered with an error (' + res.status + ').');
      return res.json();
    }, function () { clearTimeout(timer); throw new Error('The store could not be reached. Check the internet and the address.'); });
  }
  /**
   * One exchange. mode: 'run' (normal), 'start' (first phone), 'join' (second phone).
   * Resolves to a short text for the parent; rejects with a reason. Never throws into Child Mode.
   */
  function exchangeWith(cfg, mode) {
    var first = cfg.code !== shareKeysFor ? P.keysFromCode(cfg.code).then(function (k) { shareKeys = k; shareKeysFor = cfg.code; return k; }) : Promise.resolve(shareKeys);
    return first.then(function (k) {
      return storeCall(cfg, k.box, 'GET').then(function (boxed) {
        return (boxed === null ? Promise.resolve(null) : P.unseal(k, boxed)).then(function (text) {
          // From here to the save: one go, nothing else can run in between.
          var now = Date.now();
          var remote = text === null ? null : P.parse(text, now);          // not ours, damaged or changed = not used at all
          if (mode === 'join' && !remote) throw new Error(boxed === null ? 'Nothing is stored for this family code at this address. Check both, letter by letter.' : 'The stored list does not open with this family code. Check the code.');
          if (mode === 'start' && boxed !== null) throw new Error('Something is already stored for this code. Try again.');
          var unreadable = boxed !== null && !remote;
          var base = mode === 'run' ? shareBase() : null, dev = deviceId();
          var before = shareLocal(), mine = P.fromLocal(before, base, now, dev);
          var merged = P.merge(P.settle(mine, base, remote || P.empty(), now), remote || P.empty(), now), back = P.toLocal(merged, dev);
          // What is about to be kept and sent must itself pass the strict reading, or nothing happens.
          var mergedText = P.canon(merged);
          if (!P.parse(mergedText, now)) throw new Error('This phone\'s list could not be prepared for sharing (it may be too long). Nothing was changed, and nothing was sent to the other phone.');
          var changed = !P.same({ v: before.videos, c: before.channels, i: before.blockedIds.slice().sort(), w: before.blockedWords.slice().sort(), s: before.shelfData, l: before.limit },
                                { v: back.videos, c: back.channels, i: back.blockedIds, w: back.blockedWords, s: back.shelfData, l: back.limit });
          if (changed) {
            library.replaceShared(back);                                    // throws if it cannot be saved: then nothing else changes
            write(K_SHELVES, S.toJson(back.shelfData)); shelfData = back.shelfData;
            var t = readOwnTime(); t.limit = T.cleanLimit(back.limit); writeTime(t);
          }
          write(K_OTHERS, JSON.stringify(back.others));
          var upload = (!remote || !P.same(merged, remote))
            ? P.seal(k, mergedText, crypto.getRandomValues(new Uint8Array(12))).then(function (sealed) { return storeCall(cfg, k.box, 'PUT', sealed); })
            : Promise.resolve();
          return upload.then(function () {
            // The notes of this exchange are kept only now, when the store really has it. After a
            // failed upload the next exchange sees this phone's changes as changes again.
            write(K_SHARE_BASE, mergedText);
            write(K_SHARE_AT, String(Date.now()));
            return { changed: changed, unreadable: unreadable };
          });
        });
      });
    });
  }
  /** The quiet exchange: at start, when Poppy comes back to the front, now and then, after changes. Failures are kept for the Share page; nothing is shown to the child. */
  var shareProblem = null, shareWhat = '';
  function exchange() {
    var cfg = shareConfig();
    if (!cfg || sharing || busy2 || !canSave || !mayUseChildMode()) return Promise.resolve();
    if (navigator.onLine === false) return Promise.resolve();
    sharing = true;
    return exchangeWith(cfg, 'run').then(function (r) {
      shareProblem = r.unreadable ? 'The stored copy could not be read; this phone\'s list was put there again.' : null;
      sharing = false;
      if (r.changed) afterShared();
      else if (inParent() && !editing) renderParent();
    }, function (e) { sharing = false; shareProblem = e && e.message ? e.message : 'The exchange failed.'; if (inParent() && !editing) renderParent(); });
  }
  /** The other phone changed something: show it. A playing video is checked by its own loop (still approved?). */
  function afterShared() {
    tidyHistory();
    if (inParent()) { lastStep = null; if (!editing) renderParent(); }
    else if (gate === 'CHILD' && (!$('home').hidden || !$('timeup').hidden)) showHome();
  }
  setTimeout(exchange, 2000);
  setInterval(exchange, 10 * 60 * 1000);
  // Poppy comes back to the front (an iPhone keeps the page asleep in memory and does not start it
  // afresh): exchange then too, so the other phone's changes show. At most once a minute.
  var lastBack = 0;
  function cameBack() {
    if (document.hidden) return;
    var now = Date.now();
    if (now - lastBack < 60000 && now >= lastBack) return;
    lastBack = now; setTimeout(exchange, 1000);
  }
  document.addEventListener('visibilitychange', cameBack);
  window.addEventListener('pageshow', function (e) { if (e.persisted) cameBack(); });
  window.addEventListener('online', function () { setTimeout(exchange, 1500); });

  function shareSetUp(mode) {
    if (!inParent() || sharing || busy2) return;
    var host = P.cleanHost($('share-host').value);
    if (!host) { say('That is not the address of a Firebase store. It ends in firebasedatabase.app or firebaseio.com.', true, 'f-host'); renderParent(); return; }
    var code = mode === 'join' ? P.cleanCode($('share-code').value) : P.codeFromBytes(crypto.getRandomValues(new Uint8Array(15)));
    if (!code) { say('The family code has 24 letters and numbers. Check it.', true, 'f-code'); renderParent(); return; }
    var cfg = { host: host, code: code };
    sharing = true; shareWhat = mode; message = null; renderParent();
    exchangeWith(cfg, mode).then(function () {
      write(K_SHARE, JSON.stringify(cfg));
      sharing = false; shareWhat = ''; shareProblem = null; $('share-host').value = ''; $('share-code').value = '';
      showSecret = mode === 'start';
      say(mode === 'start' ? 'Sharing is on. Now type the address and the family code below into the other phone.' : 'Sharing is on. Both phones now hold the same list.');
      lastStep = null; if (inParent()) renderParent();
    }, function (e) {
      // Nothing is kept from a failed try: no address, no code.
      sharing = false; shareWhat = ''; try { localStorage.removeItem(K_SHARE_BASE); } catch (x) {}
      say(e && e.message ? e.message : 'That did not work.', true); if (inParent()) renderParent();
    });
  }
  $('share-start').addEventListener('click', function () { shareSetUp('start'); });
  $('share-join').addEventListener('click', function () {
    if (!inParent()) return;
    ask('Join the shared list?', 'This phone takes over the shared list. Where the two phones disagree about a video, a channel, a block or the daily limit, the more careful one wins (hidden beats approved, blocked beats not blocked, the shorter limit wins). Start page buttons come from the shared list. What only this phone has is added to both.', 'Join', false, function () { shareSetUp('join'); }, 's');
  });
  $('share-now').addEventListener('click', function () {
    if (!inParent() || sharing) return;
    message = null; shareWhat = 'now';
    var p = exchange();
    if (!sharing) shareWhat = '';                       // nothing was asked (no internet, or YouTube is being asked right now)
    renderParent();
    p.then(function () { shareWhat = ''; if (inParent()) { say(shareProblem || 'Exchanged. Both phones hold the same list once the other one has been online.', !!shareProblem); renderParent(); } });
  });
  $('share-show').addEventListener('click', function () { if (inParent()) { showSecret = !showSecret; renderParent(); } });
  $('share-stop').addEventListener('click', function () {
    ask('Stop sharing on this phone?', 'This phone keeps its list as it is now, but no longer exchanges it. The other phone and the stored copy are not changed. The family code is forgotten on this phone.', 'Stop sharing', true, function () {
      try { [K_SHARE, K_SHARE_BASE, K_SHARE_AT, K_OTHERS].forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
      shareKeys = null; shareKeysFor = ''; showSecret = false; shareProblem = null;
      say('Sharing is off on this phone.'); renderParent();
    }, 's');
  });
  function shareAt() { try { return parseInt(readRaw(K_SHARE_AT) || '0', 10) || 0; } catch (e) { return 0; } }
  function renderShare() {
    var cfg = shareConfig(), at = shareAt();
    $('share-off').hidden = !!cfg; $('share-on').hidden = !cfg;
    $('share-state').textContent = at ? 'Last exchange: ' + new Date(at).toLocaleString() : 'No exchange yet';
    waitBtn($('share-start'), 'Start sharing (first phone)', 'Asking the store\u2026', shareWhat === 'start');
    waitBtn($('share-join'), 'Join (second phone)', 'Asking the store\u2026', shareWhat === 'join');
    waitBtn($('share-now'), 'Exchange now', 'Asking the store\u2026', shareWhat === 'now');
    $('share-start').disabled = $('share-join').disabled = $('share-now').disabled = sharing || busy2;
    $('share-show').textContent = showSecret ? 'Hide' : 'Show';
    $('share-show').setAttribute('aria-label', showSecret ? 'Hide the family code' : 'Show the family code');
    $('share-code-state').textContent = showSecret ? 'Shown below' : 'Hidden';
    $('share-secret').hidden = !(cfg && showSecret);
    if (cfg && showSecret) { $('share-secret-host').textContent = cfg.host; $('share-secret-code').textContent = P.showCode(cfg.code); }
    else { $('share-secret-host').textContent = ''; $('share-secret-code').textContent = ''; }
    if (cfg && shareProblem && !message) say('Sharing: ' + shareProblem, true);
  }

  function renderAbout() { $('app-version').textContent = 'This copy of Poppy: ' + APP_VERSION; }

  // ---- the whole Parent Mode screen ----
  var PAGES = {
    review: ['Review', renderReview], channels: ['Channels', renderChannels], add: ['Add a video or channel', renderAdd],
    words: ['Blocked words', renderWords], time: ['Daily watch time', renderTime], share: ['Share with the other phone', renderShare],
    look: ['Look of Child Mode', renderLook], shelf: ['Start page button', renderShelfEditor], key: ['YouTube API key', renderKey],
    backup: ['Save or restore your list', function () {}], about: ['About, privacy and terms', renderAbout]
  };
  var wideQuery = window.matchMedia ? window.matchMedia('(min-width: 600px)') : null;
  function isWide() { return wideQuery ? wideQuery.matches : window.innerWidth >= 600; }
  /** The page that shows. In a wide window the right side is never empty: Review, or the key page while there is no key. */
  function shownPage() {
    if (page === 'shelf' && !editing) page = 'look';
    if (page !== null && !Object.prototype.hasOwnProperty.call(PAGES, page)) page = null;
    if (page !== null) return page;
    return isWide() ? (getKey() ? 'review' : 'key') : null;
  }
  /** Opens a page from the home list. Nothing is saved and no browser history entry is made. */
  function go(to, part) {
    if (!inParent()) return;
    closeEditor();
    page = to; message = null;
    if (part) reviewTab = part;
    renderParent();
  }
  var goButtons = document.querySelectorAll('#pm-home [data-go]');
  for (var gb = 0; gb < goButtons.length; gb++) (function (b) {
    b.addEventListener('click', function () { go(b.getAttribute('data-go'), b.getAttribute('data-seg')); });
  })(goButtons[gb]);
  $('start-here-go').addEventListener('click', function () { go('key'); });
  $('pm-back').addEventListener('click', function () {
    if (!inParent()) return;
    if (page === 'shelf') closeEditor(); else page = null;
    message = null; renderParent();
  });
  $('undo-btn').addEventListener('click', function () { var s = lastStep; lastStep = null; if (s) act(function () { library.undo(s); }); });
  // Turning the phone changes the width: one page, or list and page side by side. Nothing typed is lost.
  var onWidth = function () { if (inParent() && !$('parent').hidden) renderParent(); };
  try { if (wideQuery && wideQuery.addEventListener) wideQuery.addEventListener('change', onWidth); else if (wideQuery && wideQuery.addListener) wideQuery.addListener(onWidth); } catch (e) {}
  // Typing into a box takes its red message away.
  var fieldInputs = document.querySelectorAll('#parent .fieldwrap input');
  for (var fi = 0; fi < fieldInputs.length; fi++) (function (inp) {
    inp.addEventListener('input', function () {
      var wrap = inp.closest('.fieldwrap');
      if (message && messageField && wrap && wrap.id === messageField) { message = null; renderParent(); }
    });
  })(fieldInputs[fi]);

  /** Today: the time of day. Another day: the date. */
  function shortWhen(ms) {
    var d = new Date(ms), now = new Date();
    try {
      return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    } catch (e) { return d.toLocaleString(); }
  }
  /** The home page: the three numbers and what each entry of the list says about itself. */
  function renderHome(cur) {
    var g = reviewGroups(), t = readTime(), cfg = shareConfig(), at = shareAt(), has = !!getKey();
    $('tile-waiting').textContent = String(g.WAITING.length);
    $('tile-showing').textContent = String(g.SHOWN.length);
    $('tile-channels').textContent = String(library.channels.length);
    $('note-review').textContent = g.WAITING.length ? g.WAITING.length + ' waiting' : 'Nothing waiting';
    $('note-channels').textContent = countText(library.channels.length, 'channel', 'channels') +
      (library.lastCheckAt > 0 ? ' \u00B7 checked ' + shortWhen(library.lastCheckAt) : '');
    $('note-words').textContent = countText(library.blockedWords.length, 'word', 'words');
    $('note-time').textContent = (t.limit ? t.limit + ' minutes' : 'No limit') + ' \u00B7 ' + Math.floor(t.day.usedSeconds / 60) + ' watched today';
    $('note-share').textContent = !cfg ? 'Off' : shareProblem ? 'On \u00B7 the last exchange did not work' : 'On' + (at ? ' \u00B7 last exchange ' + shortWhen(at) : '');
    $('note-share').classList.toggle('bad', !!(cfg && shareProblem));
    $('note-look').textContent = CARD_NAMES[look.card] + ' cards \u00B7 ' + START_NAMES[look.start];
    $('note-key').textContent = has ? 'Saved' : 'Not saved yet';
    $('start-here').hidden = has;
    var here = cur === 'shelf' ? 'look' : cur;
    for (var i = 0; i < goButtons.length; i++) {
      var b = goButtons[i];
      if (b.className !== 'pm-nav') continue;
      if (isWide() && b.getAttribute('data-go') === here) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
  }

  function renderParent() {
    if (!inParent() || $('parent').hidden) return;
    var wide = isWide(), cur = shownPage();
    $('pm-home').hidden = !wide && cur !== null;
    $('pm-pane').hidden = cur === null;
    try { renderHome(cur); } catch (e) {}
    var u = $('undo'), m = $('pmsg'), failed = false;
    if (cur === null) { u.hidden = true; lastShown = null; return; }
    for (var name in PAGES) $('page-' + name).hidden = name !== cur;
    $('pm-title').textContent = PAGES[cur][0];
    $('pm-title').setAttribute('aria-level', wide ? '2' : '1');
    // With the list beside it, only the button editor needs a way back.
    $('pm-back').hidden = wide && cur !== 'shelf';
    $('pm-back').setAttribute('aria-label', cur === 'shelf' ? 'Back to Look of Child Mode' : 'Back to Parent Mode');
    var labels = $('pm-body').querySelectorAll('.pm-label');
    for (var i = 0; i < labels.length; i++) labels[i].setAttribute('aria-level', wide ? '3' : '2');
    try { PAGES[cur][1](); } catch (e) { failed = true; }
    // A problem with a text box is written under that box; everything else goes on top of the page.
    var wraps = $('pm-body').querySelectorAll('.fieldwrap'), under = null;
    for (var w = 0; w < wraps.length; w++) {
      var mine = !failed && !busy2 && message && messageBad && messageField === wraps[w].id && !$('page-' + cur).hidden && $('page-' + cur).contains(wraps[w]);
      var err = wraps[w].querySelector('.fielderr');
      wraps[w].classList.toggle('bad', !!mine);
      err.hidden = !mine; err.textContent = '';
      if (mine) { under = wraps[w]; err.appendChild(icon('alert')); err.appendChild(document.createTextNode(message)); }
    }
    var waitingSign = busy2 && !busyWhat;          // a button shows the waiting sign itself when it can
    m.textContent = '';
    if (failed) { m.hidden = false; m.className = 'pmsg bad'; m.textContent = 'Poppy could not show this list.'; }
    else if (waitingSign) { m.hidden = false; m.className = 'pmsg'; m.appendChild(icon('spin', 'spin')); m.appendChild(document.createTextNode('Asking YouTube\u2026')); }
    else if (message && !under && !busy2) { m.hidden = false; m.className = messageBad ? 'pmsg bad' : 'pmsg'; m.textContent = message; }
    else m.hidden = true;
    u.hidden = !(lastStep && cur === 'review');
    if (lastStep) $('undo-text').textContent = lastStep.what + ': ' + lastStep.title;
    $('pm-body').classList.toggle('withundo', !u.hidden);
    if (cur !== lastShown) { $('pm-body').scrollTop = 0; lastShown = cur; }
  }
  /** Parent Mode always opens on its home page. (With no key, "Start here" is on top of it.) */
  function openParentTab() { page = null; lastShown = null; reviewTab = 'WAITING'; }

  // ---- once a day, while Poppy is open: new uploads, fresh names, Made for Kids marks ----
  function lastDailyTry() { try { var n = parseInt(readRaw(K_TRY) || '0', 10); return isFinite(n) ? n : 0; } catch (e) { return 0; } }
  function dailyCheck() {
    if (!canSave || !getKey() || busy2 || !mayUseChildMode()) return;
    var now = Date.now();
    if (!R.dailyCheckDue(library.lastCheckAt, lastDailyTry(), now)) return;
    try { write(K_TRY, String(now)); } catch (e) { return; }
    busy2 = true;
    fullCheck().catch(function () {}).then(function () {
      busy2 = false;
      if (inParent()) renderParent();
      else if (gate === 'CHILD' && !$('home').hidden) showHome();   // new "Allow all" videos appear; nothing else changes
    });
  }
  tidyHistory();
  // Videos whose length is not known yet (saved before Poppy asked for it, or received from the other
  // phone) are asked about once at start, so Shorts leave the list without waiting for the daily check.
  setTimeout(function () {
    if (!canSave || !getKey() || busy2 || !library.videos.length) return;
    if (library.swept === SWEEP_ROUND && !library.lengthUnknownIds().length) return;
    (library.swept === SWEEP_ROUND ? lookUpKids() : sweep()).then(function () { if (inParent()) renderParent(); else if (gate === 'CHILD' && !$('home').hidden) showHome(); });
  }, 1500);
  setTimeout(dailyCheck, 3000);
  setInterval(dailyCheck, 10 * 60 * 1000);

  route();
})();
