/*
 * Poppy: ONE SHARED LIST FOR BOTH PHONES. The rules, pure (no screen, no
 * storage, no network). The Android app has the same rules in ShareRules.kt
 * and both are tested with the same examples.
 *
 * What is shared: videos and channels with the parent's decisions, blocked
 * videos and words, the start page buttons, the daily limit, today's watch
 * time. NOT shared: PIN, API key, watch history, the look.
 *
 * SAFETY
 * - The data is scrambled (AES-256-GCM) on the phone with a key made from
 *   the family code. The store only ever sees scrambled text.
 * - Data from the store CAN approve a video, so it is accepted only if it
 *   opens with the family key AND every part of it is well-formed.
 *   Anything else is ignored whole: nothing changes on the phone.
 * - Merging: every item (a video's decision, a channel, a word, a button,
 *   the limit) carries the time it was last changed; the newer one wins.
 *   Same time: the STRICTER one wins. A block stays stronger than an
 *   approval, because blocks are their own list (rules.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'), require('./shelves.js'), require('./time.js'));
  else root.PoppyShare = factory(root.PoppyRules, root.PoppyShelves, root.PoppyTime);
})(typeof self !== 'undefined' ? self : this, function (R, S, T) {
  'use strict';

  var VERSION = 1;
  var FUTURE_MS = 5 * 60 * 1000;                  // a time-stamp further ahead than this is treated as "now"
  var KEEP_REMOVED_MS = 180 * 24 * 60 * 60 * 1000; // how long "this was removed" is remembered
  var FIRST = 1;                                   // the stamp of everything a phone had before it joined
  // Everything counted together: videos, channels, blocks, buttons, marks, and the notes of removed ones.
  // Was 3000 until 2027-01-02: a real list reached it and sharing stopped. Keep alike in ShareRules.kt,
  // and keep the size rule for "c" in FIREBASE-STEPS.txt big enough for it.
  var MAX_ITEMS = 10000;
  var THUMB_HOSTS = ['https://yt3.ggpht.com/', 'https://yt3.googleusercontent.com/'];   // where YouTube keeps channel pictures

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isNum(x) { return typeof x === 'number' && Number.isSafeInteger(x) && x >= 0; }   // whole numbers only
  /** Has something readable in it and no space at either end. The same test on Android, on purpose simple. */
  function tidy(x, max) { return isStr(x) && x.length >= 1 && x.length <= max && x !== '__proto__' && !/^\s*$/.test(x) && x.charAt(0) !== ' ' && x.charAt(x.length - 1) !== ' '; }
  /** A channel picture may only come from YouTube's own picture hosts. Anything else = no picture. */
  function thumb(x) { return isStr(x) && x.length <= 500 && (x.indexOf(THUMB_HOSTS[0]) === 0 || x.indexOf(THUMB_HOSTS[1]) === 0) ? x : ''; }
  /** For this phone's own numbers: a whole number from 0 up, whatever was saved. */
  function whole(n) { return typeof n === 'number' && isFinite(n) && n > 0 ? Math.min(Math.floor(n), Number.MAX_SAFE_INTEGER) : 0; }
  function cut(x, max) { return isStr(x) ? x.slice(0, max) : ''; }
  function isStr(x) { return typeof x === 'string'; }
  function keys(o) { return Object.keys(o).sort(); }
  /** Text with the keys in a fixed order, so two equal states give the same text on every phone. */
  function canon(x) {
    if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
    if (isObj(x)) return '{' + keys(x).map(function (k) { return JSON.stringify(k) + ':' + canon(x[k]); }).join(',') + '}';
    return JSON.stringify(x);
  }
  function same(a, b) { return canon(a) === canon(b); }

  // ------------------------------------------------------------ family code
  // 24 letters and numbers. No I, L, O, U, so nothing can be misread when typing.
  var ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', CODE_LENGTH = 24;
  /** bytes: 15 random bytes (120 bits). */
  function codeFromBytes(bytes) {
    if (!bytes || bytes.length !== 15) throw new Error('need 15 bytes');
    var bits = '', out = '';
    for (var i = 0; i < 15; i++) bits += ('00000000' + bytes[i].toString(2)).slice(-8);
    for (var j = 0; j < CODE_LENGTH; j++) out += ALPHABET.charAt(parseInt(bits.substr(j * 5, 5), 2));
    return out;
  }
  /** What the parent typed, tidied: capitals, no spaces or dashes, O = 0, I and L = 1. null if it is not a code. */
  function cleanCode(text) {
    if (!isStr(text)) return null;
    // only plain letters become capitals; any other sign makes the code wrong
    var s = text.replace(/[a-z]/g, function (c) { return c.toUpperCase(); }).replace(/[\s\-_.]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (s.length !== CODE_LENGTH) return null;
    for (var i = 0; i < s.length; i++) if (ALPHABET.indexOf(s.charAt(i)) < 0) return null;
    return s;
  }
  function showCode(code) { return code.replace(/(.{4})(?=.)/g, '$1 '); }
  /** The store's address as typed, tidied to its host name. Only Firebase's own two kinds of address. null if not one. */
  function cleanHost(text) {
    if (!isStr(text)) return null;
    if (/[^\x00-\x7F]/.test(text.trim())) return null;
    var s = text.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    return /^[a-z0-9][a-z0-9-]{2,62}(\.[a-z0-9-]{2,30})?\.(firebaseio\.com|firebasedatabase\.app)$/.test(s) ? s : null;
  }

  // ------------------------------------------------------------ reading a shared state
  var STATUSES = ['APPROVED', 'PENDING', 'HIDDEN'], MODES = ['REVIEW_EACH', 'ALLOW_ALL'], KIDS = ['YES', 'NO', 'UNKNOWN'];
  function empty() {
    return { v: VERSION, videos: {}, channels: {}, blockedIds: {}, blockedWords: {}, shelves: {}, shelfOrder: [], marks: {},
      limit: { minutes: 0, at: 0 }, watch: { day: 0, used: {}, extra: {} }, lastCheckAt: 0 };
  }
  function need(ok) { if (!ok) throw new Error('bad shared data'); }
  function stampOf(x, now) { need(isNum(x)); return x > now + FUTURE_MS ? now : x; }
  /**
   * Checks every part. Anything unknown, missing or of the wrong kind = null
   * (the whole state is refused). Stamps from the future are pulled back to now.
   */
  function check(o, now) {
    try {
      need(isObj(o) && o.v === VERSION);
      var out = empty(), n = 0;
      need(isObj(o.videos) && isObj(o.channels) && isObj(o.blockedIds) && isObj(o.blockedWords) && isObj(o.shelves) && isObj(o.marks));
      keys(o.videos).forEach(function (id) {
        var e = o.videos[id]; need(++n <= MAX_ITEMS && R.isVideoId(id) && isObj(e) && typeof e.del === 'boolean');
        if (e.del) { out.videos[id] = { del: true, at: stampOf(e.at, now) }; return; }
        var i = e.info; need(STATUSES.indexOf(e.st) >= 0 && isObj(i) && isStr(i.title) && isStr(i.channelId) && isStr(i.channelTitle) && isNum(i.addedAt) && isNum(i.refreshedAt) && KIDS.indexOf(i.kids) >= 0);
        need(i.title.length <= 500 && i.channelId.length <= 100 && i.channelTitle.length <= 300);
        out.videos[id] = { del: false, st: e.st, at: stampOf(e.at, now),
          info: { title: i.title, channelId: i.channelId, channelTitle: i.channelTitle, addedAt: i.addedAt, refreshedAt: Math.min(i.refreshedAt, now + FUTURE_MS), kids: i.kids } };
      });
      keys(o.channels).forEach(function (id) {
        var e = o.channels[id]; need(++n <= MAX_ITEMS && tidy(id, 100) && isObj(e) && typeof e.del === 'boolean');
        if (e.del) { out.channels[id] = { del: true, at: stampOf(e.at, now) }; return; }
        var i = e.info; need(MODES.indexOf(e.mode) >= 0 && isObj(i) && isStr(i.title) && tidy(i.uploadsId, 100) && isStr(i.thumbUrl) && isNum(i.addedAt) && isNum(i.refreshedAt));
        need(i.title.length <= 300);
        out.channels[id] = { del: false, mode: e.mode, at: stampOf(e.at, now),
          info: { title: i.title, uploadsId: i.uploadsId, thumbUrl: thumb(i.thumbUrl), addedAt: i.addedAt, refreshedAt: Math.min(i.refreshedAt, now + FUTURE_MS) } };
      });
      keys(o.blockedIds).forEach(function (id) { var e = o.blockedIds[id]; need(++n <= MAX_ITEMS && R.isVideoId(id) && isObj(e) && typeof e.on === 'boolean'); out.blockedIds[id] = { on: e.on, at: stampOf(e.at, now) }; });
      keys(o.blockedWords).forEach(function (w) { var e = o.blockedWords[w]; need(++n <= MAX_ITEMS && tidy(w, 100) && w.length >= 2 && isObj(e) && typeof e.on === 'boolean'); out.blockedWords[w] = { on: e.on, at: stampOf(e.at, now) }; });
      keys(o.shelves).forEach(function (id) {
        var e = o.shelves[id]; need(++n <= MAX_ITEMS && tidy(id, 40) && isObj(e) && typeof e.del === 'boolean');
        if (e.del) { need(id !== S.HOME_ID); out.shelves[id] = { del: true, at: stampOf(e.at, now) }; return; }
        need(tidy(e.name, S.MAX_NAME) && S.ICONS.indexOf(e.icon) >= 0 && S.TINTS.indexOf(e.tint) >= 0);
        out.shelves[id] = { del: false, name: e.name, icon: e.icon, tint: e.tint, at: stampOf(e.at, now) };
      });
      need(Array.isArray(o.shelfOrder) && o.shelfOrder.length <= 200);
      o.shelfOrder.forEach(function (id) { need(tidy(id, 40)); if (out.shelfOrder.indexOf(id) < 0) out.shelfOrder.push(id); });
      keys(o.marks).forEach(function (c) { var e = o.marks[c]; need(++n <= MAX_ITEMS && tidy(c, 100) && isObj(e) && tidy(e.shelf, 40)); out.marks[c] = { shelf: e.shelf, at: stampOf(e.at, now) }; });
      need(isObj(o.limit) && isNum(o.limit.minutes) && o.limit.minutes <= T.MAX_LIMIT_MINUTES);
      out.limit = { minutes: o.limit.minutes, at: stampOf(o.limit.at, now) };
      need(isObj(o.watch) && isNum(o.watch.day) && isObj(o.watch.used) && isObj(o.watch.extra));
      // A day far ahead (a phone with a wrong date) would switch the shared limit off for a long time: not used.
      var dayOk = o.watch.day <= Math.floor(now / 86400000) + 2;
      if (dayOk) out.watch.day = o.watch.day;
      ['used', 'extra'].forEach(function (part) {
        need(keys(o.watch[part]).length <= 50);
        keys(o.watch[part]).forEach(function (d) { need(/^[a-z0-9]{6,20}$/.test(d) && isNum(o.watch[part][d])); if (dayOk) out.watch[part][d] = o.watch[part][d]; });
      });
      need(isNum(o.lastCheckAt)); out.lastCheckAt = Math.min(o.lastCheckAt, now);
      return out;
    } catch (e) { return null; }
  }
  /** From text. null if it is not a complete, well-formed shared state. */
  function parse(text, now) { try { return check(JSON.parse(text), now); } catch (e) { return null; } }

  // ------------------------------------------------------------ this phone's own lists -> a shared state
  /**
   * local: { videos[], channels[], blockedIds[], blockedWords[], shelfData, limit, lastCheckAt, watch: { day, used, extra } }
   *        (watch = what THIS phone counted today)
   * base:  the shared state of the last exchange, or null before the first one.
   * An item that is the same as in `base` keeps its time-stamp. An item that
   * changed since then gets the time `now`. An item that is gone is noted as
   * removed. Before the first exchange everything gets the stamp FIRST: what
   * is already in the store then wins over it.
   */
  function fromLocal(local, base, now, device) {
    var first = !base, out = empty(); base = base || empty();
    function stamp(old, sameAsOld) { return first ? FIRST : (old && sameAsOld ? old.at : now); }
    function removed(part) { keys(base[part]).forEach(function (k) { if (!has(out[part], k)) out[part][k] = base[part][k].del ? base[part][k] : { del: true, at: now }; }); }
    // Only what the other phone will accept is put in; odd values are tidied here, never there.
    local.videos.forEach(function (v) {
      if (!R.isVideoId(v.id) || STATUSES.indexOf(v.status) < 0) return;
      var old = has(base.videos, v.id) ? base.videos[v.id] : null;
      out.videos[v.id] = { del: false, st: v.status, at: stamp(old, !!old && !old.del && old.st === v.status),
        info: { title: cut(v.title, 500), channelId: cut(v.channelId, 100), channelTitle: cut(v.channelTitle, 300), addedAt: whole(v.addedAt), refreshedAt: whole(v.refreshedAt), kids: KIDS.indexOf(v.kids) >= 0 ? v.kids : 'UNKNOWN' } };
    });
    removed('videos');
    local.channels.forEach(function (c) {
      if (!tidy(c.id, 100) || !tidy(c.uploadsId, 100)) return;
      var mode = c.mode === 'ALLOW_ALL' ? 'ALLOW_ALL' : 'REVIEW_EACH';
      var old = has(base.channels, c.id) ? base.channels[c.id] : null;
      out.channels[c.id] = { del: false, mode: mode, at: stamp(old, !!old && !old.del && old.mode === mode),
        info: { title: cut(c.title, 300), uploadsId: c.uploadsId, thumbUrl: thumb(c.thumbUrl), addedAt: whole(c.addedAt), refreshedAt: whole(c.refreshedAt) } };
    });
    removed('channels');
    function flags(part, list, ok) {
      list.forEach(function (k) { if (!ok(k)) return; var old = has(base[part], k) ? base[part][k] : null; out[part][k] = { on: true, at: stamp(old, !!old && old.on === true) }; });
      keys(base[part]).forEach(function (k) { if (!has(out[part], k)) out[part][k] = base[part][k].on ? { on: false, at: now } : base[part][k]; });
    }
    flags('blockedIds', local.blockedIds, R.isVideoId); flags('blockedWords', local.blockedWords, function (w) { return tidy(w, 100) && w.length >= 2; });
    local.shelfData.shelves.forEach(function (s) {
      if (!tidy(s.id, 40) || !tidy(s.name, S.MAX_NAME) || S.ICONS.indexOf(s.icon) < 0 || S.TINTS.indexOf(s.tint) < 0) return;
      var old = has(base.shelves, s.id) ? base.shelves[s.id] : null;
      out.shelves[s.id] = { del: false, name: s.name, icon: s.icon, tint: s.tint, at: stamp(old, !!old && !old.del && old.name === s.name && old.icon === s.icon && old.tint === s.tint) };
      out.shelfOrder.push(s.id);
    });
    removed('shelves');
    // A mark says which button a channel is on. "fun" = the home button = not marked.
    var marks = {}; keys(local.shelfData.channels).forEach(function (c) { if (tidy(c, 100) && tidy(local.shelfData.channels[c], 40)) marks[c] = local.shelfData.channels[c]; });
    keys(base.marks).forEach(function (c) { if (!has(marks, c)) marks[c] = S.HOME_ID; });
    keys(marks).forEach(function (c) { var old = has(base.marks, c) ? base.marks[c] : null; out.marks[c] = { shelf: marks[c], at: stamp(old, !!old && old.shelf === marks[c]) }; });
    var minutes = Math.min(whole(local.limit), T.MAX_LIMIT_MINUTES);
    out.limit = { minutes: minutes, at: stamp(base.limit, base.limit.minutes === minutes) };
    if (first) out.limit.at = FIRST;
    // Watch time: each phone only ever reports its own count.
    out.watch = { day: base.watch.day, used: copyNums(base.watch.used), extra: copyNums(base.watch.extra) };
    var day = whole(local.watch.day);
    if (day > out.watch.day) out.watch = { day: day, used: {}, extra: {} };
    if (day === out.watch.day) {
      out.watch.used[device] = Math.max(has(out.watch.used, device) ? out.watch.used[device] : 0, whole(local.watch.used));
      out.watch.extra[device] = Math.max(has(out.watch.extra, device) ? out.watch.extra[device] : 0, whole(local.watch.extra));
    }
    out.lastCheckAt = Math.max(base.lastCheckAt, Math.min(whole(local.lastCheckAt), now));
    return out;
  }
  function copyNums(o) { var c = {}; keys(o).forEach(function (k) { c[k] = o[k]; }); return c; }

  // ------------------------------------------------------------ when the time-stamps alone must not decide
  var PARTS = ['videos', 'channels', 'blockedIds', 'blockedWords', 'shelves', 'marks'];
  /** How careful a decision is. Higher = more careful. Buttons and marks have no "careful". */
  function rank(part, e) {
    if (part === 'videos') return e.del ? 3 : RANK.video[e.st];
    if (part === 'channels') return e.del ? 3 : RANK.channel[e.mode];
    if (part === 'blockedIds' || part === 'blockedWords') return e.on ? 1 : 0;
    if (part === 'limit') return e.minutes === 0 ? 0 : 100000 - e.minutes;
    return 0;
  }
  /** The decision itself, without its time and without the facts from YouTube. */
  function dec(part, e) {
    if (part === 'videos') return e.del ? 'del' : e.st;
    if (part === 'channels') return e.del ? 'del' : e.mode;
    if (part === 'blockedIds' || part === 'blockedWords') return e.on ? 'on' : 'off';
    if (part === 'shelves') return e.del ? 'del' : canon([e.name, e.icon, e.tint]);
    if (part === 'marks') return e.shelf;
    return String(e.minutes);
  }
  function withAt(e, at) { var c = {}; keys(e).forEach(function (k) { c[k] = e[k]; }); c.at = at; return c; }
  function settleOne(part, m, b, r, hasBase, now) {
    var top = Math.max(now, r.at + 1);
    // No memory of the last exchange (a phone that joins, or lost its notes): time-stamps prove
    // nothing, so this phone's decision is kept only where it is the MORE CAREFUL one.
    if (!hasBase) return rank(part, m) > rank(part, r) ? withAt(m, top) : m;
    var theirs = function () { return (r.del || m.del || !m.info) ? r : withInfo(r, m.info); };
    if (dec(part, m) === dec(part, r)) return m;
    // Nothing was decided here since the last exchange. A MORE CAREFUL decision from the other phone is
    // taken whatever the clocks say (a phone with a slow clock must not lose its hides). A looser one
    // is left to the time-stamps, so that an old copy of the store cannot bring an approval back.
    if (b && dec(part, m) === dec(part, b)) return rank(part, r) > rank(part, m) ? theirs() : m;
    // Decided here since the last exchange. If the other phone decided too, and more carefully, it wins,
    // however the clocks stand. Otherwise this phone's decision is the newest, whatever its clock says.
    var remoteDecided = !b || dec(part, r) !== dec(part, b);
    if (remoteDecided && rank(part, r) > rank(part, m)) return theirs();
    return withAt(m, top);
  }
  function withInfo(e, info) { var c = withAt(e, e.at); c.info = info; return c; }
  /**
   * mine: from fromLocal(local, base, ...). remote: what the store holds (checked), or empty().
   * Gives `mine` back with the time-stamps put right, ready for merge(). Run before every merge.
   */
  function settle(mine, base, remote, now) {
    var out = {}; keys(mine).forEach(function (k) { out[k] = mine[k]; });
    PARTS.forEach(function (part) {
      var next = {};
      keys(mine[part]).forEach(function (k) {
        var m = mine[part][k];
        next[k] = has(remote[part], k) ? settleOne(part, m, base && has(base[part], k) ? base[part][k] : null, remote[part][k], !!base, now) : m;
      });
      out[part] = next;
    });
    out.limit = settleOne('limit', mine.limit, base ? base.limit : null, remote.limit, !!base, now);
    return out;
  }

  // ------------------------------------------------------------ merging two shared states
  var RANK = { video: { HIDDEN: 4, PENDING: 2, APPROVED: 1 }, channel: { REVIEW_EACH: 2, ALLOW_ALL: 1 } };
  function strict(kind, e) { return e.del ? 3 : RANK[kind][kind === 'video' ? e.st : e.mode]; }
  /** Newer wins. Same time: the stricter one; still the same: a fixed order, so both phones choose alike. */
  function newer(a, b, rankA, rankB) {
    if (a.at !== b.at) return a.at > b.at ? a : b;
    if (rankA !== rankB) return rankA > rankB ? a : b;
    return canon(a) >= canon(b) ? a : b;
  }
  function freshest(a, b) {
    if (a.refreshedAt !== b.refreshedAt) return a.refreshedAt > b.refreshedAt ? a : b;
    return canon(a) >= canon(b) ? a : b;
  }
  /** a and b must both have passed check(). The result does not depend on their order. */
  function merge(a, b, now) {
    var out = empty();
    function each(part, pickOne) {
      var all = {}; keys(a[part]).forEach(function (k) { all[k] = 1; }); keys(b[part]).forEach(function (k) { all[k] = 1; });
      keys(all).forEach(function (k) {
        var x = has(a[part], k) ? a[part][k] : null, y = has(b[part], k) ? b[part][k] : null;
        var e = !x ? y : !y ? x : pickOne(x, y);
        // "Removed" is never forgotten: a phone that was away for long could bring the item back.
        // "Unblocked" is forgotten after half a year: the worst that can follow is an old block coming back.
        if (e.on === false && e.at < now - KEEP_REMOVED_MS) return;
        out[part][k] = e;
      });
    }
    function decided(kind) {
      return function (x, y) {
        var d = newer(x, y, strict(kind, x), strict(kind, y));
        if (d.del) return { del: true, at: d.at };
        // The decision and the facts from YouTube are merged apart: a fresher
        // title on one phone never undoes the other phone's decision.
        var info = x.del ? y.info : y.del ? x.info : freshest(x.info, y.info);
        var e = { del: false, at: d.at, info: info };
        if (kind === 'video') e.st = d.st; else e.mode = d.mode;
        return e;
      };
    }
    each('videos', decided('video'));
    each('channels', decided('channel'));
    each('blockedIds', function (x, y) { return newer(x, y, x.on ? 1 : 0, y.on ? 1 : 0); });
    each('blockedWords', function (x, y) { return newer(x, y, x.on ? 1 : 0, y.on ? 1 : 0); });
    each('shelves', function (x, y) { return newer(x, y, x.del ? 1 : 0, y.del ? 1 : 0); });
    each('marks', function (x, y) { return newer(x, y, 0, 0); });
    // the home button can never be removed
    if (!has(out.shelves, S.HOME_ID) || out.shelves[S.HOME_ID].del) out.shelves[S.HOME_ID] = { del: false, name: 'Fun', icon: 'STAR', tint: 'SKY', at: FIRST };
    // Order of the buttons: the order of the side that sorts first, then the rest. Fixed, so both phones agree.
    var first = canon(a.shelfOrder) <= canon(b.shelfOrder) ? a.shelfOrder : b.shelfOrder, second = first === a.shelfOrder ? b.shelfOrder : a.shelfOrder;
    first.concat(second).forEach(function (id) { if (out.shelfOrder.indexOf(id) < 0 && has(out.shelves, id) && !out.shelves[id].del) out.shelfOrder.push(id); });
    keys(out.shelves).forEach(function (id) { if (!out.shelves[id].del && out.shelfOrder.indexOf(id) < 0) out.shelfOrder.push(id); });
    // The limit: newer wins; same time: the tighter limit (0 = no limit is the loosest).
    var tight = function (m) { return m === 0 ? 0 : 100000 - m; };
    out.limit = newer(a.limit, b.limit, tight(a.limit.minutes), tight(b.limit.minutes));
    // Watch time: the later day wins; on the same day each phone's own count only ever grows.
    if (a.watch.day !== b.watch.day) { var w = a.watch.day > b.watch.day ? a.watch : b.watch; out.watch = { day: w.day, used: copyNums(w.used), extra: copyNums(w.extra) }; }
    else {
      out.watch.day = a.watch.day;
      ['used', 'extra'].forEach(function (part) {
        keys(a.watch[part]).concat(keys(b.watch[part])).forEach(function (d) { out.watch[part][d] = Math.max(has(a.watch[part], d) ? a.watch[part][d] : 0, has(b.watch[part], d) ? b.watch[part][d] : 0); });
      });
    }
    out.lastCheckAt = Math.max(a.lastCheckAt, b.lastCheckAt);
    return out;
  }

  // ------------------------------------------------------------ a shared state -> this phone's own lists
  /** What this phone should now hold. `others` = what the OTHER phones watched and added today. */
  function toLocal(state, device) {
    var videos = [], channels = [];
    keys(state.videos).forEach(function (id) { var e = state.videos[id]; if (e.del) return;
      videos.push({ id: id, title: e.info.title, channelId: e.info.channelId, channelTitle: e.info.channelTitle, status: e.st, addedAt: e.info.addedAt, refreshedAt: e.info.refreshedAt, kids: e.info.kids }); });
    keys(state.channels).forEach(function (id) { var e = state.channels[id]; if (e.del) return;
      channels.push({ id: id, title: e.info.title, uploadsId: e.info.uploadsId, thumbUrl: e.info.thumbUrl, mode: e.mode, addedAt: e.info.addedAt, refreshedAt: e.info.refreshedAt }); });
    // newest first, as the lists are kept on the phone
    videos.sort(function (x, y) { return y.addedAt - x.addedAt || (x.id < y.id ? -1 : 1); });
    channels.sort(function (x, y) { return y.addedAt - x.addedAt || (x.id < y.id ? -1 : 1); });
    var shelves = state.shelfOrder.filter(function (id) { return has(state.shelves, id) && !state.shelves[id].del; })
      .map(function (id) { var s = state.shelves[id]; return { id: id, name: s.name, icon: s.icon, tint: s.tint }; });
    var marks = {};
    keys(state.marks).forEach(function (c) { var sh = state.marks[c].shelf; if (sh !== S.HOME_ID && has(state.shelves, sh) && !state.shelves[sh].del) marks[c] = sh; });
    var others = { day: state.watch.day, seconds: 0, extra: 0 };
    keys(state.watch.used).forEach(function (d) { if (d !== device) others.seconds += state.watch.used[d]; });
    keys(state.watch.extra).forEach(function (d) { if (d !== device) others.extra += state.watch.extra[d]; });
    return {
      videos: videos, channels: channels,
      blockedIds: keys(state.blockedIds).filter(function (k) { return state.blockedIds[k].on; }),
      blockedWords: keys(state.blockedWords).filter(function (k) { return state.blockedWords[k].on; }),
      // through the buttons' own reader: at most 8, the home button always there
      shelfData: S.parse(S.toJson({ shelves: shelves, channels: marks })),
      limit: state.limit.minutes, lastCheckAt: state.lastCheckAt, others: others
    };
  }

  // ------------------------------------------------------------ scrambling
  var SALT = 'poppy-share-v1', ROUNDS = 210000;
  function subtle() { return (typeof crypto !== 'undefined' && crypto.subtle) ? crypto.subtle : null; }
  function b64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function unb64(text) { var s = atob(text), out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  function hex(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += ('0' + bytes[i].toString(16)).slice(-2); return s; }
  function utf8(text) { return new TextEncoder().encode(text); }
  /** From the family code: the secret key, and the long address of this family's box in the store. */
  function keysFromCode(code) {
    var c = subtle();
    return c.importKey('raw', utf8(code), 'PBKDF2', false, ['deriveBits']).then(function (k) {
      return c.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8(SALT), iterations: ROUNDS }, k, 512);
    }).then(function (bits) {
      var all = new Uint8Array(bits);
      return c.importKey('raw', all.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']).then(function (key) { return { key: key, box: hex(all.slice(32, 64)) }; });
    });
  }
  /** nonce: 12 fresh random bytes for every call. */
  function seal(k, text, nonce) {
    return subtle().encrypt({ name: 'AES-GCM', iv: nonce, additionalData: utf8(SALT + '|' + k.box) }, k.key, utf8(text))
      .then(function (ct) { return { v: VERSION, n: b64(nonce), c: b64(new Uint8Array(ct)) }; });
  }
  /** The text, or null when the box is empty, damaged, changed by anyone without the code, or for another family. */
  function unseal(k, boxed) {
    try {
      if (!isObj(boxed) || boxed.v !== VERSION || !isStr(boxed.n) || !isStr(boxed.c)) return Promise.resolve(null);
      var nonce = unb64(boxed.n); if (nonce.length !== 12) return Promise.resolve(null);
      return subtle().decrypt({ name: 'AES-GCM', iv: nonce, additionalData: utf8(SALT + '|' + k.box) }, k.key, unb64(boxed.c))
        .then(function (pt) { return new TextDecoder('utf-8', { fatal: true }).decode(pt); }, function () { return null; }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  return {
    VERSION: VERSION, FIRST: FIRST, CODE_LENGTH: CODE_LENGTH, KEEP_REMOVED_MS: KEEP_REMOVED_MS, FUTURE_MS: FUTURE_MS,
    canon: canon, same: same, codeFromBytes: codeFromBytes, cleanCode: cleanCode, showCode: showCode, cleanHost: cleanHost,
    empty: empty, check: check, parse: parse, fromLocal: fromLocal, settle: settle, merge: merge, toLocal: toLocal,
    keysFromCode: keysFromCode, seal: seal, unseal: unseal
  };
});
