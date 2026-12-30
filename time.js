/*
 * Poppy web app: the rules of the daily watch time and of the watch
 * history. Same rules as TimeRules.kt and HistoryStore.kt in the Android
 * app. Pure: no browser needed, tested with node.
 *
 * - The limit is a number of minutes per day. 0 means "no limit".
 * - Only time while a video is really playing is counted.
 * - Time is up when the counted time reaches the limit plus any extra time
 *   the parent added today. A video that is already playing may finish;
 *   after that no video starts.
 * - The count starts again at 0 only when a NEW day begins. Closing the
 *   page, or setting the clock back, never resets it.
 * - It is Poppy's own rule, not YouTube's.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PoppyTime = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NO_LIMIT = 0, MAX_LIMIT_MINUTES = 240, STEP_MINUTES = 15;
  /** One count step can never add more than this, even if the phone was asleep in between. */
  var MAX_STEP_SECONDS = 5;
  var DAY_MS = 24 * 60 * 60 * 1000, KEEP_MS = 30 * DAY_MS;

  function whole(x) { return typeof x === 'number' && isFinite(x) && x >= 0 ? Math.floor(x) : 0; }
  function isVideoId(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id); }

  /** Days since 1970 in the phone's own time zone. offsetMinutes = new Date(now).getTimezoneOffset(). */
  function dayNumber(now, offsetMinutes) { return Math.floor((now - offsetMinutes * 60000) / DAY_MS); }

  /** Keeps a typed or saved limit inside sensible bounds. Anything unreadable = no limit. */
  function cleanLimit(minutes) {
    if (typeof minutes !== 'number' || !isFinite(minutes)) return NO_LIMIT;
    return Math.max(NO_LIMIT, Math.min(MAX_LIMIT_MINUTES, Math.round(minutes)));
  }
  /** A saved day, made safe: { day, usedSeconds, extraMinutes }. */
  function cleanDay(saved) {
    saved = saved && typeof saved === 'object' ? saved : {};
    return { day: whole(saved.day), usedSeconds: whole(saved.usedSeconds), extraMinutes: Math.min(whole(saved.extraMinutes), 24 * 60) };
  }
  /** A new day gives a fresh count. The same day, or an EARLIER day (clock set back), keeps it. */
  function forToday(saved, today) { return today > saved.day ? { day: today, usedSeconds: 0, extraMinutes: 0 } : saved; }
  function addWatched(day, seconds) {
    var s = typeof seconds === 'number' && isFinite(seconds) ? Math.max(0, Math.min(MAX_STEP_SECONDS, seconds)) : 0;
    return { day: day.day, usedSeconds: day.usedSeconds + s, extraMinutes: day.extraMinutes };
  }
  function addExtra(day, minutes) {
    var m = typeof minutes === 'number' && isFinite(minutes) ? Math.max(0, Math.floor(minutes)) : 0;
    return { day: day.day, usedSeconds: day.usedSeconds, extraMinutes: Math.min(day.extraMinutes + m, 24 * 60) };
  }
  function allowedSeconds(limitMinutes, day) { return (limitMinutes + day.extraMinutes) * 60; }
  /** Seconds left today, or null when there is no limit. Never below 0. */
  function remainingSeconds(limitMinutes, day) {
    if (limitMinutes <= NO_LIMIT) return null;
    return Math.max(0, allowedSeconds(limitMinutes, day) - day.usedSeconds);
  }
  /** True when no NEW video may start. */
  function timeIsUp(limitMinutes, day) { return remainingSeconds(limitMinutes, day) === 0; }

  /**
   * "Time left today" as flowers for a child: how many of 5 flowers are still lit.
   * null = no limit (nothing is shown). All the time left = 5; one flower goes out with
   * every fifth of the day's time; 0 only when the time is up.
   */
  function flowersLeft(limitMinutes, extraMinutes, usedSeconds) {
    if (!(limitMinutes > NO_LIMIT)) return null;
    var total = (limitMinutes + whole(extraMinutes)) * 60;
    var left = Math.max(0, total - whole(usedSeconds));
    return Math.max(0, Math.min(5, Math.ceil(5 * left / total)));
  }

  /**
   * May a play of this video be written to the watch history?
   * YouTube's policy: for a "Made for Kids" video, tracking must be off.
   * Only a video YouTube has said is NOT made for kids may be recorded;
   * "not looked up yet" counts as made for kids.
   */
  function mayRecord(kids) { return kids === 'NO'; }

  // ---- watch history: rows { id, startedAt, seconds }, same file format as Android's history.json ----
  /** Unreadable = empty. Rows with a bad id or bad numbers are dropped. */
  function historyParse(text) {
    try {
      var a = JSON.parse(text);
      if (!Array.isArray(a)) return [];
      var out = [];
      a.forEach(function (o) {
        if (o && typeof o === 'object' && isVideoId(o.id) && typeof o.startedAt === 'number' && isFinite(o.startedAt) && typeof o.seconds === 'number' && isFinite(o.seconds) && o.seconds > 0)
          out.push({ id: o.id, startedAt: o.startedAt, seconds: Math.floor(o.seconds) });
      });
      return out;
    } catch (e) { return []; }
  }
  /** Drops rows older than 30 days. */
  function historyPrune(entries, now) { var limit = now - KEEP_MS; return entries.filter(function (e) { return e.startedAt >= limit; }); }
  /** Saves (or updates) one play. A play is recognised by its video and start time. */
  function historyRecord(entries, id, startedAt, seconds, now) {
    if (!isVideoId(id) || !(seconds > 0)) return entries;
    var out = entries.filter(function (e) { return !(e.id === id && e.startedAt === startedAt); });
    out.push({ id: id, startedAt: startedAt, seconds: Math.floor(seconds) });
    return historyPrune(out, now);
  }
  /** Deletes every row of these videos (used when YouTube marks them "Made for Kids"). */
  function historyForget(entries, ids) { return entries.filter(function (e) { return ids.indexOf(e.id) < 0; }); }

  return {
    NO_LIMIT: NO_LIMIT, MAX_LIMIT_MINUTES: MAX_LIMIT_MINUTES, STEP_MINUTES: STEP_MINUTES, MAX_STEP_SECONDS: MAX_STEP_SECONDS, KEEP_MS: KEEP_MS,
    dayNumber: dayNumber, cleanLimit: cleanLimit, cleanDay: cleanDay, forToday: forToday, addWatched: addWatched, addExtra: addExtra,
    allowedSeconds: allowedSeconds, remainingSeconds: remainingSeconds, timeIsUp: timeIsUp, flowersLeft: flowersLeft, mayRecord: mayRecord,
    historyParse: historyParse, historyPrune: historyPrune, historyRecord: historyRecord, historyForget: historyForget
  };
});
