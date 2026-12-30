/*
 * Poppy web app: ALL the rules (PIN waits, and which videos a child may
 * see), with nothing of the browser in them, so they can be tested alone
 * (web/tests/*.test.js, run with node).
 * PIN: same rules as the Android app:
 *   5 wrong tries are free, then a wait of 30 seconds; every further
 *   wrong try doubles the wait, up to 15 minutes.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PoppyRules = factory();
})(this, function () {
  'use strict';

  var PIN_LENGTH = 4;
  var FREE_TRIES = 5;
  var FIRST_WAIT_MS = 30 * 1000;
  var MAX_WAIT_MS = 15 * 60 * 1000;

  function isPin(text) { return typeof text === 'string' && /^[0-9]{4}$/.test(text); }

  /** How long to wait after this many wrong tries in a row. */
  function waitMs(fails) {
    if (!(fails >= FREE_TRIES)) return 0;
    var w = FIRST_WAIT_MS;
    for (var i = FREE_TRIES; i < fails && w < MAX_WAIT_MS; i++) w *= 2;
    return Math.min(w, MAX_WAIT_MS);
  }

  /** A saved lock that cannot be read counts as "many wrong tries": the longest wait, from now. */
  function cleanLock(saved, now) {
    if (saved === null || saved === undefined) return { fails: 0, setAt: 0, until: 0 };
    var ok = typeof saved === 'object' &&
      Number.isInteger(saved.fails) && saved.fails >= 0 &&
      Number.isFinite(saved.setAt) && Number.isFinite(saved.until) && saved.until >= saved.setAt;
    if (!ok) return { fails: 99, setAt: now, until: now + MAX_WAIT_MS };
    return { fails: saved.fails, setAt: saved.setAt, until: saved.until };
  }

  /** The lock after one more wrong try. */
  function afterWrong(lock, now) {
    var fails = lock.fails + 1;
    return { fails: fails, setAt: now, until: now + waitMs(fails) };
  }

  /**
   * How long the pad stays shut. If the phone's clock was set BACK to
   * before the wait began, the whole wait counts again from now.
   */
  function remainingMs(lock, now) {
    if (lock.until <= lock.setAt) return 0;
    if (now < lock.setAt) return lock.until - lock.setAt;
    return Math.max(0, lock.until - now);
  }

  /** Free tries left before the first wait (0 once waits have begun). */
  function triesLeft(lock) { return Math.max(0, FREE_TRIES - lock.fails); }

  // ====================================================================
  // The video rules. A copy of the Android app's Rules.kt; keep them equal.
  //
  // CORE RULE: a video is hidden unless a parent approved it.
  // Order, strongest first:
  //   1. Blocked video          -> hidden. Block always wins.
  //   2. Blocked word in title  -> hidden. Block always wins.
  //   3. Cannot be checked      -> hidden.
  //   4. Parent pressed Hide    -> hidden.
  //   5. Parent approved it     -> shown.
  //   6. Channel is "Allow all" -> shown.
  //   7. Anything else          -> hidden (waiting for review).
  // ====================================================================

  var DAY_MS = 24 * 60 * 60 * 1000;
  var MAX_INFO_AGE_MS = 30 * DAY_MS;   // YouTube: saved information may be kept 30 days without a refresh
  var REFRESH_AFTER_MS = 25 * DAY_MS;  // so it is refreshed after 25
  var CHECK_EVERY_MS = DAY_MS;
  var RETRY_AFTER_MS = 60 * 60 * 1000;
  var MIN_WORD_LENGTH = 2;
  var DAILY_SEARCHES = 100;

  /** Only the first two are shown to the child. */
  var VISIBLE = { SHOWN_APPROVED: true, SHOWN_BY_CHANNEL: true };
  function isVisible(decision) { return VISIBLE[decision] === true; }

  function isVideoId(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id); }

  function normalize(text) { return String(text).normalize('NFKC').toLowerCase(); }

  /** Letters and digits of scripts that put spaces between words. */
  var PLAIN = /^(?:\p{Nd}|(?=\p{L})[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}])$/u;
  function isPlainLetter(c) { return PLAIN.test(c); }

  /** Tidies a word the parent typed. Returns null if it is too short to use. */
  function cleanWord(raw) {
    if (typeof raw !== 'string') return null;
    var w = normalize(raw).trim().replace(/\s+/g, ' ');
    return w.length >= MIN_WORD_LENGTH ? w : null;
  }

  /**
   * The first blocked word found in the title, or null. Capital letters do
   * not matter. A word of normal (Latin) letters must stand alone: "gun"
   * blocks "Toy Gun!" but not "begun". Words in scripts written without
   * spaces (like Khmer) match anywhere.
   */
  function blockedWordIn(title, blockedWords) {
    var text = normalize(title);
    for (var i = 0; i < blockedWords.length; i++) {
      var word = cleanWord(blockedWords[i]);
      if (!word) continue;
      var from = text.indexOf(word);
      while (from >= 0) {
        var before = from > 0 ? text.charAt(from - 1) : '';
        var after = text.charAt(from + word.length);
        var gluedBefore = before !== '' && isPlainLetter(before) && isPlainLetter(word.charAt(0));
        var gluedAfter = after !== '' && isPlainLetter(after) && isPlainLetter(word.charAt(word.length - 1));
        if (!gluedBefore && !gluedAfter) return blockedWords[i];
        from = text.indexOf(word, from + 1);
      }
    }
    return null;
  }

  /** A video can be checked only if we really know what it is, and the information is not too old. */
  function canBeChecked(video, now) {
    return isVideoId(video.id) &&
      typeof video.title === 'string' && video.title.trim() !== '' &&
      video.refreshedAt > 0 &&
      now - video.refreshedAt <= MAX_INFO_AGE_MS;
  }

  /** channelMode: 'ALLOW_ALL', 'REVIEW_EACH' or null. blockedIds: array. */
  // ---- Shorts (owner's rule, 2026-12-29): a video of 60 seconds or less is not wanted anywhere in Poppy.
  // YouTube gives no mark for "Short"; the length (videos.list, contentDetails.duration) is official data.
  var SHORT_MAX_SECONDS = 60;
  /** "PT1M5S" -> 65. "P0D" (a live broadcast) -> 0. Missing or unreadable -> -1 = not known. */
  function durationSeconds(text) {
    if (typeof text !== 'string') return -1;
    var m = /^P(?:(\d{1,5})D)?(?:T(?:(\d{1,5})H)?(?:(\d{1,5})M)?(?:(\d{1,7})S)?)?$/.exec(text);
    if (!m || text === 'P' || text.charAt(text.length - 1) === 'T') return -1;
    return (+(m[1] || 0)) * 86400 + (+(m[2] || 0)) * 3600 + (+(m[3] || 0)) * 60 + (+(m[4] || 0));
  }
  /** Only a KNOWN length from 1 to 60 seconds. 0 (live) and -1 (not known) are not Shorts. */
  function isShort(seconds) { return typeof seconds === 'number' && seconds >= 1 && seconds <= SHORT_MAX_SECONDS; }
  /**
   * Every channel has a list of exactly its Shorts: the channel id with "UUSH" in place of "UC"
   * (like the uploads list, "UU"). YouTube's written documentation does not name it, so it may
   * stop working one day; the 60-second rule above stays as the second net. null = no such list.
   */
  function shortsListId(channelId) { return typeof channelId === 'string' && /^UC[A-Za-z0-9_-]{22}$/.test(channelId) ? 'UUSH' + channelId.slice(2) : null; }
  /** Poppy does not keep this video: a Short by length, or one whose owner does not allow playing outside YouTube. */
  function unwanted(info) { return !!info && (isShort(cleanSeconds(info.seconds)) || info.embed === 'NO'); }
  /** A saved length: a whole number from 0 up, anything else = -1 (not known). */
  function cleanSeconds(x) { return typeof x === 'number' && isFinite(x) && x >= 0 && Math.floor(x) === x && x <= 9999999 ? x : -1; }

  function decide(video, channelMode, blockedIds, blockedWords, now) {
    if (blockedIds.indexOf(video.id) >= 0) return 'BLOCKED_VIDEO';
    if (blockedWordIn(typeof video.title === 'string' ? video.title : '', blockedWords) !== null) return 'BLOCKED_WORD';
    if (!canBeChecked(video, now)) return 'CANNOT_CHECK';
    if (video.status === 'HIDDEN') return 'HIDDEN';
    if (video.status === 'APPROVED') return 'SHOWN_APPROVED';
    if (video.status === 'PENDING' && channelMode === 'ALLOW_ALL') return 'SHOWN_BY_CHANNEL';
    return 'WAITING';
  }

  /** True when the once-a-day check should run now. 0 = never. */
  function dailyCheckDue(lastSuccessAt, lastTryAt, now) {
    var sinceSuccess = now - lastSuccessAt, sinceTry = now - lastTryAt;
    // A clock that jumped backwards must not stop the check for ever.
    var successIsOld = !(lastSuccessAt > 0) || sinceSuccess >= CHECK_EVERY_MS || sinceSuccess < 0;
    var tryIsOld = !(lastTryAt > 0) || sinceTry >= RETRY_AFTER_MS || sinceTry < 0;
    return successIsOld && tryIsOld;
  }

  /**
   * The ORDER of the child's videos: one video from each channel in turn.
   * Inside a channel newest first; the channel with the newest video goes
   * first. Same list = same order. It only orders; it never adds a video.
   */
  function mixByChannel(videos) {
    function newestFirst(a, b) { return (b.addedAt - a.addedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }
    var byChannel = {}, order = [];
    videos.forEach(function (v) {
      var k = 'c:' + v.channelId;
      if (!byChannel[k]) { byChannel[k] = []; order.push(k); }
      byChannel[k].push(v);
    });
    var groups = order.map(function (k) { return byChannel[k].slice().sort(newestFirst); });
    groups.sort(function (a, b) { return newestFirst(a[0], b[0]); });
    var longest = groups.reduce(function (m, g) { return Math.max(m, g.length); }, 0), mixed = [];
    for (var round = 0; round < longest; round++) groups.forEach(function (g) { if (g[round]) mixed.push(g[round]); });
    return mixed;
  }

  /**
   * Understands YouTube links. null = not a YouTube link at all.
   * Otherwise { kind: 'video' | 'playlist' | 'channelId' | 'handle' | 'user' | 'unsupported', value }.
   */
  function parsePastedLink(raw) {
    var text = String(raw === null || raw === undefined ? '' : raw).trim();
    if (text === '' || /\s/.test(text)) return null;
    if (text.charAt(0) === '@' && text.length > 1) return { kind: 'handle', value: text };
    var url;
    try { url = new URL(text.indexOf('://') >= 0 ? text : 'https://' + text); } catch (e) { return null; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    var host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '').replace(/^music\./, '');
    var parts = url.pathname.split('/').filter(function (p) { return p !== ''; }).map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
    var bad = { kind: 'unsupported', value: '' };
    if (host === 'youtu.be') return isVideoId(parts[0]) ? { kind: 'video', value: parts[0] } : bad;
    if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
    var first = parts[0], second = parts[1];
    if (!first) return bad;
    if (first === 'watch') { var v = url.searchParams.get('v'); return isVideoId(v) ? { kind: 'video', value: v } : bad; }
    if (['shorts', 'embed', 'live', 'v'].indexOf(first) >= 0) return isVideoId(second) ? { kind: 'video', value: second } : bad;
    if (first === 'playlist') { var l = url.searchParams.get('list'); return l && l.trim() ? { kind: 'playlist', value: l } : bad; }
    if (first === 'channel' && second && second.trim()) return { kind: 'channelId', value: second };
    if (first.charAt(0) === '@' && first.length > 1) return { kind: 'handle', value: first };
    if (first === 'user' && second && second.trim()) return { kind: 'user', value: second };
    return bad;
  }

  /** The day in Pacific Time (YYYY-MM-DD): that is when YouTube resets its daily allowance. */
  function pacificDay(now) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
  }

  return {
    MAX_INFO_AGE_MS: MAX_INFO_AGE_MS, REFRESH_AFTER_MS: REFRESH_AFTER_MS, CHECK_EVERY_MS: CHECK_EVERY_MS,
    RETRY_AFTER_MS: RETRY_AFTER_MS, MIN_WORD_LENGTH: MIN_WORD_LENGTH, DAILY_SEARCHES: DAILY_SEARCHES,
    isVisible: isVisible, isVideoId: isVideoId, cleanWord: cleanWord, blockedWordIn: blockedWordIn,
    SHORT_MAX_SECONDS: SHORT_MAX_SECONDS, durationSeconds: durationSeconds, isShort: isShort, cleanSeconds: cleanSeconds, shortsListId: shortsListId, unwanted: unwanted,
    canBeChecked: canBeChecked, decide: decide, dailyCheckDue: dailyCheckDue, mixByChannel: mixByChannel,
    parsePastedLink: parsePastedLink, pacificDay: pacificDay,
    PIN_LENGTH: PIN_LENGTH, FREE_TRIES: FREE_TRIES, FIRST_WAIT_MS: FIRST_WAIT_MS, MAX_WAIT_MS: MAX_WAIT_MS,
    isPin: isPin, waitMs: waitMs, cleanLock: cleanLock, afterWrong: afterWrong,
    remainingMs: remainingMs, triesLeft: triesLeft
  };
});
