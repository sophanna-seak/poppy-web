/*
 * Poppy web app: the PIN rules, with nothing of the browser in them, so
 * they can be tested alone (web/tests/rules.test.js, run with node).
 * Same rules as the Android app:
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

  return {
    PIN_LENGTH: PIN_LENGTH, FREE_TRIES: FREE_TRIES, FIRST_WAIT_MS: FIRST_WAIT_MS, MAX_WAIT_MS: MAX_WAIT_MS,
    isPin: isPin, waitMs: waitMs, cleanLock: cleanLock, afterWrong: afterWrong,
    remainingMs: remainingMs, triesLeft: triesLeft
  };
});
