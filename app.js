/*
 * Poppy web app, step W2: child home and player.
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

  function showHome() {
    closePlayer();
    var list = approvedList();
    fill($('grid'), list, false);
    $('empty').hidden = list.length > 0;
    $('player').hidden = true;
    $('home').hidden = false;
    window.scrollTo(0, 0);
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

    closePlayer();
    VID = video.id; frameLoads = 0; unknown = 0;

    $('title').textContent = video.title;
    var others = approvedList().filter(function (v) { return v.id !== video.id; });
    fill($('more'), others, true);
    $('home').hidden = true;
    $('player').hidden = false;
    window.scrollTo(0, 0);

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

  showHome();
})();
