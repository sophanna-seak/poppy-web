/*
 * Poppy web app: START PAGE BUTTONS ("shelves"). Same rules and the same
 * saved format as Shelves.kt in the Android app.
 *
 * The parent names a few buttons (Study, Fun, ...) and marks each saved
 * channel with one of them. Child Mode then opens on a start page with
 * those buttons.
 *
 * This file only SORTS videos that are already allowed. It never decides
 * whether a video may be shown: that stays in rules.js / library.js.
 * Whatever goes wrong here (damaged data, unknown button, removed button),
 * a video lands on the "home" button; it is never shown where it was not
 * approved and never lost. Pure: no browser needed, tested with node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PoppyShelves = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** The picture on a button, for a child who cannot read. */
  var ICONS = ['BOOK', 'STAR', 'NOTE', 'NUMBERS', 'PENCIL', 'HEART', 'SUN'];
  var ICON_LABELS = { BOOK: 'Book', STAR: 'Star', NOTE: 'Music', NUMBERS: 'Numbers', PENCIL: 'Pencil', HEART: 'Heart', SUN: 'Sun' };
  var TINTS = ['YELLOW', 'SKY', 'MINT', 'LILAC', 'PEACH', 'ROSE'];
  var TINT_LABELS = { YELLOW: 'Yellow', SKY: 'Blue', MINT: 'Green', LILAC: 'Lilac', PEACH: 'Peach', ROSE: 'Rose' };

  /** The button that holds everything the parent has not marked. It can be renamed, never removed. */
  var HOME_ID = 'fun', MAX_SHELVES = 8, MAX_NAME = 16;
  function home() { return { id: HOME_ID, name: 'Fun', icon: 'STAR', tint: 'SKY' }; }
  /** What a new Poppy starts with. "Study" stays invisible to the child until a channel is marked with it. */
  function defaults() { return { shelves: [{ id: 'study', name: 'Study', icon: 'BOOK', tint: 'YELLOW' }, home()], channels: {} }; }

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function known(data, id) { return data.shelves.some(function (s) { return s.id === id; }); }
  function copy(data) {
    var channels = {};
    Object.keys(data.channels).forEach(function (k) { channels[k] = data.channels[k]; });
    return { shelves: data.shelves.map(function (s) { return { id: s.id, name: s.name, icon: s.icon, tint: s.tint }; }), channels: channels };
  }

  /** A tidy name, or null when nothing readable is left. */
  function cleanName(raw) {
    if (typeof raw !== 'string') return null;
    var s = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME).trim();
    return s ? s : null;
  }
  function cleanIcon(x) { return ICONS.indexOf(x) >= 0 ? x : 'STAR'; }
  function cleanTint(x) { return TINTS.indexOf(x) >= 0 ? x : 'SKY'; }

  /** The button a channel's videos belong to. Unknown channel, unknown button, no channel: the home button. */
  function shelfIdFor(data, channelId) {
    if (typeof channelId !== 'string' || !has(data.channels, channelId)) return HOME_ID;
    var wanted = data.channels[channelId];
    return known(data, wanted) ? wanted : HOME_ID;
  }

  /** The buttons the child sees: only those that hold at least one allowed video, in the parent's order. */
  function visible(data, shelfIdsWithVideos) {
    return data.shelves.filter(function (s) { return shelfIdsWithVideos.indexOf(s.id) >= 0; });
  }

  function add(data, name, icon, tint) {
    var clean = cleanName(name);
    if (clean === null || data.shelves.length >= MAX_SHELVES) return data;
    var n = 1;
    while (known(data, 's' + n)) n++;
    var next = copy(data);
    next.shelves.push({ id: 's' + n, name: clean, icon: cleanIcon(icon), tint: cleanTint(tint) });
    return next;
  }

  function edit(data, id, name, icon, tint) {
    var clean = cleanName(name);
    if (clean === null) return data;
    var next = copy(data);
    next.shelves.forEach(function (s) { if (s.id === id) { s.name = clean; s.icon = cleanIcon(icon); s.tint = cleanTint(tint); } });
    return next;
  }

  /** Removes a button. Its channels go back to the home button. The home button itself stays. */
  function remove(data, id) {
    if (id === HOME_ID) return data;
    var next = copy(data);
    next.shelves = next.shelves.filter(function (s) { return s.id !== id; });
    Object.keys(next.channels).forEach(function (k) { if (next.channels[k] === id) delete next.channels[k]; });
    return next;
  }

  function assign(data, channelId, shelfId) {
    if (typeof channelId !== 'string' || !channelId.trim() || !known(data, shelfId)) return data;
    var next = copy(data);
    if (shelfId === HOME_ID) delete next.channels[channelId]; else next.channels[channelId] = shelfId;
    return next;
  }

  function toJson(data) {
    return JSON.stringify({ v: 1, shelves: data.shelves, channels: data.channels });
  }

  /**
   * Reads saved text. Anything damaged gives the defaults: then every video
   * is on the home button, which is how Poppy worked before buttons existed.
   */
  function parse(text) {
    try {
      var rootObj = JSON.parse(text);
      if (!rootObj || typeof rootObj !== 'object' || !Array.isArray(rootObj.shelves)) return defaults();
      var seen = {}, read = [];
      rootObj.shelves.forEach(function (o) {
        if (!o || typeof o !== 'object') throw new Error('bad button');
        if (typeof o.id !== 'string' || typeof o.name !== 'string') throw new Error('bad button');
        var name = cleanName(o.name);
        if (!o.id.trim() || name === null || has(seen, o.id)) return;
        seen[o.id] = true;
        read.push({ id: o.id, name: name, icon: cleanIcon(o.icon), tint: cleanTint(o.tint) });
      });
      // The home button must always exist; it is never squeezed out by the limit.
      if (!has(seen, HOME_ID)) read.push(home());
      var others = 0;
      var shelves = read.filter(function (s) { return s.id === HOME_ID || ++others <= MAX_SHELVES - 1; });
      var data = { shelves: shelves, channels: {} };
      var map = (rootObj.channels && typeof rootObj.channels === 'object' && !Array.isArray(rootObj.channels)) ? rootObj.channels : {};
      Object.keys(map).forEach(function (channel) {
        var shelf = map[channel];
        if (channel.trim() && typeof shelf === 'string' && shelf !== HOME_ID && known(data, shelf)) data.channels[channel] = shelf;
      });
      return data;
    } catch (e) {
      return defaults();
    }
  }

  /**
   * Sorts ALREADY APPROVED videos onto the buttons. Returns
   * { shelves: the buttons the child sees, videos: { shelfId: [videos] } }.
   * Every video given in comes out exactly once; nothing is added.
   */
  function group(data, approvedVideos) {
    var videos = {}, ids = [];
    approvedVideos.forEach(function (v) {
      var id = shelfIdFor(data, v.channelId);
      if (!has(videos, id)) { videos[id] = []; ids.push(id); }
      videos[id].push(v);
    });
    return { shelves: visible(data, ids), videos: videos };
  }

  /**
   * "Poppy's pick for today": one of the ALREADY APPROVED videos, the same one all day.
   * ids = the approved videos in their usual order; day = the phone's own day number
   * (time.js dayNumber). No chance in it: the same list on the same day gives the same pick.
   * Nothing approved = null. The same rule as the Android app.
   */
  function pickOfDay(ids, day) {
    if (!Array.isArray(ids) || ids.length === 0) return null;
    var n = ids.length, d = typeof day === 'number' && isFinite(day) ? Math.floor(day) : 0;
    return ids[((d % n) + n) % n];
  }

  /**
   * The newest of ALREADY APPROVED videos, newest first, at most `max`, `skipId` left out.
   * addedAt = { videoId: time the video was approved or added } (the saved list's "addedAt",
   * the same number the usual order looks at). Same time: by id, so the order never jumps.
   * It only orders and shortens the list it is given; nothing is added.
   */
  function newest(videos, addedAt, max, skipId) {
    function at(v) { var t = addedAt && has(addedAt, v.id) ? addedAt[v.id] : 0; return typeof t === 'number' && isFinite(t) ? t : 0; }
    return videos.filter(function (v) { return v.id !== skipId; })
      .sort(function (a, b) { return (at(b) - at(a)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); })
      .slice(0, Math.max(0, max));
  }

  return {
    pickOfDay: pickOfDay, newest: newest,
    ICONS: ICONS, ICON_LABELS: ICON_LABELS, TINTS: TINTS, TINT_LABELS: TINT_LABELS,
    HOME_ID: HOME_ID, MAX_SHELVES: MAX_SHELVES, MAX_NAME: MAX_NAME,
    defaults: defaults, cleanName: cleanName, shelfIdFor: shelfIdFor, visible: visible,
    add: add, edit: edit, remove: remove, assign: assign, toJson: toJson, parse: parse, group: group
  };
});
