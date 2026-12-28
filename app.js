/*
 * Poppy web app. Step W2: child home and player. Step W3: agreement,
 * PIN and the Parent Mode gate.
 *
 * MODES: Child Mode always opens first. Parent Mode needs the PIN.
 * "In Parent Mode" is never saved: a reload, leaving the page or two
 * idle minutes always end in Child Mode.
 *
 * CORE RULE: a video is hidden unless a parent approved it.
 * In this step the approved list is three test videos, fixed here in the
 * code (as in step 1 of the Android app). Later steps replace it with the
 * list the parent manages behind the PIN.
 *
 * Everything on this page asks findApproved(). If an id is not found
 * there, the answer is "not approved": it is not shown and not played.
 */
(function () {
  'use strict';

  var APPROVED = Object.freeze([
    Object.freeze({ id: 'WwGYDA8RYZc', title: 'Shaun the Sheep! Complete Full Episodes Compilation' }),
    Object.freeze({ id: 'cT9ArcYYWGg', title: 'Larva Movie: Can They Escape?' }),
    Object.freeze({ id: 'fYmW3bzifxY', title: 'Despicable Me: Funny Scenes with Minions' })
  ]);

  /** A YouTube video code is exactly 11 letters, digits, "-" or "_". */
  function isVideoId(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id); }

  /** The video, but only if it is approved. Unknown, missing or broken = null. */
  function findApproved(id) {
    if (!isVideoId(id)) return null;
    for (var i = 0; i < APPROVED.length; i++) {
      var v = APPROVED[i];
      if (v && v.id === id && isVideoId(v.id) && typeof v.title === 'string' && v.title.trim()) return v;
    }
    return null;
  }

  /** Everything the child may see, in a fixed order. */
  function approvedList() {
    var out = [], seen = {};
    for (var i = 0; i < APPROVED.length; i++) {
      var v = APPROVED[i] ? findApproved(APPROVED[i].id) : null;
      if (v && !seen[v.id]) { seen[v.id] = true; out.push(v); }
    }
    return out;
  }

  function $(id) { return document.getElementById(id); }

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
    var name = document.createElement('div'); name.className = 'name'; name.textContent = video.title;
    var go = document.createElement('div'); go.className = 'go';
    strip.appendChild(name); strip.appendChild(go);
    b.appendChild(picture(video.id)); b.appendChild(strip);
    b.addEventListener('click', function () { play(video.id); });
    return b;
  }

  function fill(box, videos, small) {
    box.textContent = '';
    for (var i = 0; i < videos.length; i++) box.appendChild(card(videos[i], small));
  }

  // --------------------------------------------------------------- screens

  var SCREENS = ['cannot', 'agree', 'privacy', 'pin', 'parent', 'home', 'player'];
  /** Exactly one screen shows. Any screen but the player closes the player. */
  function show(id) {
    if (id !== 'player') closePlayer();
    for (var i = 0; i < SCREENS.length; i++) $(SCREENS[i]).hidden = SCREENS[i] !== id;
    window.scrollTo(0, 0);
  }

  /** The child home. Also the place every doubt in the player ends. */
  function showHome() {
    closePlayer();
    if (!mayUseChildMode()) { route(); return; }
    gate = 'CHILD';
    var list = approvedList();
    fill($('grid'), list, false);
    $('empty').hidden = list.length > 0;
    $('lock-hint').hidden = true;
    show('home');
  }

  // ---------------------------------------------------------------- player

  var player = null, timer = null, startTimer = null, VID = '', ready = false;
  var apiWanted = false, apiReady = false, pending = null;
  var frameLoads = 0, unknown = 0;
  var UNKNOWN_MAX = 4;          // about 2 seconds of "playing, but will not say what"
  var READY_WAIT_MS = 30000;    // no answer from the player at all = go Home

  /** Removes the player completely. */
  function closePlayer() {
    if (timer) { clearInterval(timer); timer = null; }
    if (startTimer) { clearTimeout(startTimer); startTimer = null; }
    pending = null;
    try { if (player && player.stopVideo) player.stopVideo(); } catch (e) {}
    try { if (player && player.destroy) player.destroy(); } catch (e) {}
    player = null; ready = false; VID = '';
    $('stage').textContent = '';
  }

  function loadApi() {
    if (apiWanted) return;
    apiWanted = true;
    var s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = function () { apiWanted = false; showHome(); };   // no internet: nothing can play
    document.head.appendChild(s);
  }
  window.onYouTubeIframeAPIReady = function () {
    apiReady = true;
    if (pending) { var p = pending; pending = null; p(); }
  };

  // Which video is showing? Asked in two ways, as in the Android app.
  function currentId() { try { var d = player.getVideoData(); return (d && d.video_id) || ''; } catch (e) { return ''; } }
  function urlId() { try { var m = /[?&]v=([A-Za-z0-9_-]{11})/.exec(player.getVideoUrl() || ''); return m ? m[1] : ''; } catch (e) { return ''; } }

  /** Runs twice a second and on every change of the player. Any doubt = Home. */
  function check() {
    if (!player || !ready) return;
    if (!findApproved(VID)) { showHome(); return; }
    var a = currentId(), b = urlId();
    if ((a && a !== VID) || (b && b !== VID)) { showHome(); return; }        // wrong video
    var s = -1; try { s = player.getPlayerState(); } catch (e) {}
    if (!(a || b) && (s === 1 || s === 3)) {
      unknown++;
      if (unknown >= UNKNOWN_MAX) { showHome(); return; }                     // plays, but will not say what
    } else unknown = 0;
    if (s === 0) showHome();                                                  // the video ended
  }

  function play(id) {
    var video = findApproved(id);
    if (!video) { showHome(); return; }       // not approved = never played
    if (gate !== 'CHILD' || !mayUseChildMode()) { route(); return; }

    closePlayer();
    VID = video.id; frameLoads = 0; unknown = 0;

    $('title').textContent = video.title;
    var others = approvedList().filter(function (v) { return v.id !== video.id; });
    fill($('more'), others, true);
    show('player');

    // We write the frame ourselves (YouTube's documentation allows this), so
    // that it is shut in from its very first moment:
    // no "allow-popups", no "allow-top-navigation", no "allow-forms".
    // The frame cannot open a window or an app, and cannot replace this page.
    var f = document.createElement('iframe');
    f.id = 'yt';
    f.title = 'YouTube video player';
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    f.setAttribute('allow', 'autoplay; encrypted-media');
    f.src = 'https://www.youtube.com/embed/' + video.id +
      '?enablejsapi=1&playsinline=1&rel=0&disablekb=1&iv_load_policy=3&fs=0' +
      '&origin=' + encodeURIComponent(location.origin);
    // The frame loads once. A second load = a tap sent it to another page.
    f.addEventListener('load', function () {
      frameLoads++;
      if (frameLoads > 1) showHome();
    });
    $('stage').appendChild(f);

    var mine = video.id;
    var attach = function () {
      if (VID !== mine || !document.getElementById('yt')) return;
      player = new YT.Player('yt', {
        events: {
          onReady: function (e) {
            if (VID !== mine) return;
            ready = true;
            if (startTimer) { clearTimeout(startTimer); startTimer = null; }
            if (!document.hidden) { try { e.target.playVideo(); } catch (x) {} }
          },
          onStateChange: function () { check(); },
          onError: function () { if (VID === mine) showHome(); }   // the video cannot be shown: back Home
        }
      });
      timer = setInterval(check, 500);
    };
    startTimer = setTimeout(function () { if (VID === mine && !ready) showHome(); }, READY_WAIT_MS);
    if (apiReady) attach(); else { pending = attach; loadApi(); }
  }

  $('back').addEventListener('click', showHome);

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

  var R = window.PoppyRules;
  var PRIVACY_VERSION = 1;   // raise when PRIVACY_TEXT changes what Poppy stores or does
  var PRIVACY_TEXT =
    'Poppy uses YouTube API Services to play videos.\n\n' +
    'By using Poppy you agree to be bound by the YouTube Terms of Service:\nhttps://www.youtube.com/t/terms\n\n' +
    'Google Privacy Policy:\nhttps://policies.google.com/privacy\n\n' +
    'WHAT POPPY KEEPS, AND WHERE\n' +
    'Everything Poppy saves stays in this browser on this phone. Poppy has no accounts, no tracking, ' +
    'no analytics and no adverts of its own. In this version Poppy keeps only: that you agreed to this ' +
    'text, your PIN (only as a scrambled check value) and the count of wrong PIN tries. It keeps no watch ' +
    'history.\n\n' +
    'WHERE THE PAGE COMES FROM\n' +
    'Poppy is a web page. Its files are handed out by GitHub Pages. Like every website, that host sees ' +
    'your phone\'s internet address when the page loads. Poppy sends it nothing else.\n\n' +
    'WHAT YOUTUBE DOES\n' +
    'Videos are played by YouTube\'s own player inside Poppy, and the video pictures come from YouTube. ' +
    'The player is run by YouTube, not by Poppy: it may show advertisements, and it may store and read ' +
    'information on this phone (for example cookies) and send information to YouTube and Google, as ' +
    'described in Google\'s Privacy Policy. Poppy does not block or change this.\n\n' +
    'DELETING\n' +
    'To delete everything Poppy has stored, remove this website\'s data in the phone\'s settings ' +
    '(iPhone: Settings > Safari > Advanced > Website Data), and remove the Poppy icon. This does not ' +
    'delete anything that YouTube or Google have stored; for that, use YouTube or your Google Account.\n\n' +
    'Poppy is a private family app. It is made for a parent to set up and for a child to watch.';

  // ---- saving. Any failure is reported; nothing is guessed. ----
  var K_AGREED = 'poppy_agreed', K_PIN = 'poppy_pin', K_LOCK = 'poppy_pin_lock';
  function readRaw(key) { return localStorage.getItem(key); }
  function write(key, value) { localStorage.setItem(key, value); }
  function storageWorks() {
    try { write('poppy_probe', '1'); var ok = readRaw('poppy_probe') === '1'; localStorage.removeItem('poppy_probe'); return ok; }
    catch (e) { return false; }
  }
  var canSave = storageWorks();
  var canHash = !!(window.crypto && crypto.subtle && crypto.getRandomValues);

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
    if (gate === 'PARENT') { show('parent'); return; }
    if (gate === 'PIN') { if (readingPrivacy) show('privacy'); else show('pin'); return; }
    showHome();
  }

  function toChild() {
    gate = 'CHILD'; readingPrivacy = false; stopPinTimer();
    document.body.classList.remove('parent-side');
    route();
  }

  // ---- agreement ----
  var texts = document.querySelectorAll('.privacy-text');
  for (var t = 0; t < texts.length; t++) texts[t].textContent = PRIVACY_TEXT;
  $('agree-yes').addEventListener('click', function () {
    try { write(K_AGREED, String(PRIVACY_VERSION)); } catch (e) { canSave = false; }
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
    else if (k === 'del') { b.textContent = '\u232B'; b.setAttribute('aria-label', 'Delete'); b.addEventListener('click', function () { onDelete(); }); }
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
    } else { note.textContent = noteText; note.className = noteBad ? 'note bad' : 'note'; }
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
          gate = 'PARENT'; touched(); route();           // first start: straight into Parent Mode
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
        stopPinTimer(); gate = 'PARENT'; touched(); route();
        return;
      }
      var left = R.triesLeft(counted);
      noteText = left > 1 ? 'Wrong PIN. ' + left + ' tries left.' : left === 1 ? 'Wrong PIN. 1 try left.' : 'Wrong PIN.';
      noteBad = true; drawPin();
    });
  }

  $('pin-back').addEventListener('click', toChild);
  $('start-child').addEventListener('click', toChild);

  // ---- the lock on the child home: it must be HELD for 2 seconds ----
  // Counted with the clock, so switching animations off cannot shorten it.
  var HOLD_MS = 2000, holdStart = 0, holdTimer = null;
  var lock = $('lock');
  function holdEnd(open) {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    var held = holdStart ? Date.now() - holdStart : 0;
    holdStart = 0; lock.classList.remove('holding');
    if (open && held >= HOLD_MS && gate === 'CHILD' && !$('home').hidden) startEnterPin();
    else if (held > 0) $('lock-hint').hidden = false;
  }
  lock.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    holdStart = Date.now(); lock.classList.add('holding');
    try { lock.setPointerCapture(e.pointerId); } catch (x) {}
    holdTimer = setTimeout(function () { holdEnd(true); }, HOLD_MS);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { lock.addEventListener(n, function () { if (holdStart) holdEnd(false); }); });
  // A screen reader or a keyboard "presses" without holding; the PIN still protects.
  lock.addEventListener('click', function (e) { if (e.detail === 0 && gate === 'CHILD') startEnterPin(); });

  // ---- Parent Mode and the PIN screen close by themselves ----
  var IDLE_MS = 2 * 60 * 1000, lastTouch = Date.now();
  function touched() { lastTouch = Date.now(); }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (n) { document.addEventListener(n, touched, true); });
  setInterval(function () { if (gate !== 'CHILD' && Date.now() - lastTouch >= IDLE_MS) toChild(); }, 1000);
  function leftPage() { if (gate !== 'CHILD') toChild(); }
  document.addEventListener('visibilitychange', function () { if (document.hidden) leftPage(); });
  window.addEventListener('pagehide', leftPage);
  // A page brought back from the browser's memory starts in Child Mode again.
  window.addEventListener('pageshow', function (e) { if (e.persisted) toChild(); });

  route();
})();
