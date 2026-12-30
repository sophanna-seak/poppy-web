/*
 * Poppy web app: the parent's saved list. A copy of the Android app's
 * Library.kt, with the same saved format (version 2), so the same file
 * can later be exported and imported on both.
 *
 * CORE RULE: a video is hidden unless a parent approved it.
 * Everything in the app asks this object, and this object asks the rules.
 * If the saved list is missing or cannot be read, the list is empty and
 * nothing is shown.
 *
 * Nothing of the browser is in here: the place to save (store.read /
 * store.write) and the clock are handed in, so it can be tested with node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'));
  else root.PoppyLibrary = factory(root.PoppyRules);
})(this, function (R) {
  'use strict';

  function kidsOf(text) { return text === 'YES' ? 'YES' : text === 'NO' ? 'NO' : 'UNKNOWN'; }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function num(x) { return typeof x === 'number' && isFinite(x) ? x : 0; }
  function mustStr(x) { if (typeof x !== 'string') throw new Error('bad list'); return x; }

  /**
   * store: { read(): string|null, write(text) }   clock: () => milliseconds
   */
  function Library(store, clock) {
    var self = this;
    self.videos = []; self.channels = []; self.blockedIds = []; self.blockedWords = []; self.lastCheckAt = 0; self.swept = 0;

    function empty() { self.videos = []; self.channels = []; self.blockedIds = []; self.blockedWords = []; self.lastCheckAt = 0; self.swept = 0; }

    function load() {
      try {
        var text = store.read();
        if (text === null || text === undefined) { empty(); return; }
        var root = JSON.parse(text);
        if (!root || typeof root !== 'object' || !Array.isArray(root.videos) || !Array.isArray(root.channels)) throw new Error('bad list');
        var videos = [];
        root.videos.forEach(function (o) {
          if (!o || typeof o !== 'object') throw new Error('bad list');
          var id = mustStr(o.id);
          if (!R.isVideoId(id)) return;
          var st = mustStr(o.status);
          // "REJECTED" is the old name for hidden. Anything unknown is hidden too.
          var status = st === 'APPROVED' ? 'APPROVED' : st === 'PENDING' ? 'PENDING' : 'HIDDEN';
          var seconds = R.cleanSeconds(o.seconds);
          if (R.isShort(seconds)) return;                 // a Short is never in the list
          videos.push({
            id: id, title: mustStr(o.title), channelId: str(o.channelId), channelTitle: str(o.channelTitle),
            status: status, addedAt: num(o.addedAt), refreshedAt: num(o.refreshedAt), kids: kidsOf(o.kids), seconds: seconds
          });
        });
        var channels = root.channels.map(function (o) {
          if (!o || typeof o !== 'object') throw new Error('bad list');
          return {
            id: mustStr(o.id), title: mustStr(o.title), uploadsId: mustStr(o.uploadsId), thumbUrl: str(o.thumbUrl),
            // Only the exact text ALLOW_ALL allows all. Anything else is "I review each".
            mode: o.mode === 'ALLOW_ALL' ? 'ALLOW_ALL' : 'REVIEW_EACH',
            addedAt: num(o.addedAt), refreshedAt: num(o.refreshedAt), older: str(o.older)
          };
        });
        // The block lists may be missing (old lists). If they are there but
        // damaged, reading fails and everything stays hidden.
        var ids = root.blockedIds === undefined ? [] : root.blockedIds;
        var words = root.blockedWords === undefined ? [] : root.blockedWords;
        if (!Array.isArray(ids) || !Array.isArray(words)) throw new Error('bad list');
        ids.forEach(mustStr); words.forEach(mustStr);
        self.videos = videos; self.channels = channels;
        self.blockedIds = ids.filter(function (x, i) { return ids.indexOf(x) === i; });
        self.blockedWords = words.slice();
        self.lastCheckAt = num(root.lastCheckAt);
        self.swept = num(root.swept);
      } catch (e) {
        // Unreadable list: nothing is approved, so nothing is shown.
        empty();
      }
    }

    /** Saves. If saving fails, the change is thrown away (the saved list stays the truth) and an error is raised. */
    function save() {
      var root = {
        version: 2, lastCheckAt: self.lastCheckAt, swept: self.swept, blockedIds: self.blockedIds, blockedWords: self.blockedWords,
        videos: self.videos.map(function (v) {
          return { id: v.id, title: v.title, channelId: v.channelId, channelTitle: v.channelTitle, status: v.status, addedAt: v.addedAt, refreshedAt: v.refreshedAt, kids: v.kids, seconds: R.cleanSeconds(v.seconds) };
        }),
        channels: self.channels.map(function (c) {
          return { id: c.id, title: c.title, uploadsId: c.uploadsId, thumbUrl: c.thumbUrl, mode: c.mode, addedAt: c.addedAt, refreshedAt: c.refreshedAt, older: str(c.older) };
        })
      };
      try { store.write(JSON.stringify(root)); }
      catch (e) { load(); throw new Error('Poppy could not save the change. Nothing was changed.'); }
    }

    function find(id) { for (var i = 0; i < self.videos.length; i++) if (self.videos[i].id === id) return self.videos[i]; return null; }
    function channelMode(channelId) { for (var i = 0; i < self.channels.length; i++) if (self.channels[i].id === channelId) return self.channels[i].mode; return null; }
    function copy(v, changes) { var o = {}, k; for (k in v) o[k] = v[k]; for (k in changes) o[k] = changes[k]; return o; }

    self.reload = load;

    self.decide = function (video) { return R.decide(video, channelMode(video.channelId), self.blockedIds, self.blockedWords, clock()); };

    /** What Child Mode may show: { id, title, channelId, channelTitle }, channels mixed evenly. */
    self.approved = function () {
      return R.mixByChannel(self.videos.filter(function (v) { return R.isVisible(self.decide(v)); }))
        .map(function (v) { return { id: v.id, title: v.title, channelId: v.channelId, channelTitle: v.channelTitle }; });
    };

    /** The video only if the rules allow the child to see it. Anything else = null. */
    self.findApproved = function (id) {
      if (!R.isVideoId(id)) return null;
      var v = find(id);
      if (!v || !R.isVisible(self.decide(v))) return null;
      return { id: v.id, title: v.title, channelId: v.channelId, channelTitle: v.channelTitle };
    };
    self.isApproved = function (id) { return self.findApproved(id) !== null; };

    self.kidsOf = function (id) { var v = find(id); return v ? v.kids : 'UNKNOWN'; };
    self.kidsUnknownIds = function () { return self.videos.filter(function (v) { return v.kids === 'UNKNOWN'; }).map(function (v) { return v.id; }); };
    self.statusOf = function (id) { var v = find(id); return v ? v.status : null; };
    self.hasChannel = function (id) { return channelMode(id) !== null; };
    self.isBlocked = function (id, title) { return self.blockedIds.indexOf(id) >= 0 || R.blockedWordIn(str(title), self.blockedWords) !== null; };

    /** The parent pressed "Add video": the video becomes approved. (A block still wins.) A Short is refused: false. */
    self.approve = function (info) {
      if (!info || !R.isVideoId(info.id)) return false;
      if (R.unwanted(info)) return false;
      var now = clock();
      self.videos = self.videos.filter(function (v) { return v.id !== info.id; }).concat([{
        id: info.id, title: str(info.title), channelId: str(info.channelId), channelTitle: str(info.channelTitle),
        status: 'APPROVED', addedAt: now, refreshedAt: now, kids: kidsOf(info.kids), seconds: R.cleanSeconds(info.seconds)
      }]);
      save();
      return true;
    };

    function stepFor(id, what) {
      var v = find(id);
      return v ? { what: what, title: v.title, videoId: id, previous: copy(v, {}), wasBlocked: self.blockedIds.indexOf(id) >= 0 } : null;
    }
    function setStatus(id, status) {
      var now = clock();
      self.videos = self.videos.map(function (v) {
        return v.id !== id ? v : copy(v, { status: status, addedAt: status === 'APPROVED' ? now : v.addedAt });
      });
      save();
    }
    /** Review: Approve / Hide. Each returns what is needed to undo it (null if the video is not saved). */
    self.approveSaved = function (id) { var s = stepFor(id, 'Approved'); if (s) setStatus(id, 'APPROVED'); return s; };
    self.hide = function (id) { var s = stepFor(id, 'Hidden'); if (s) setStatus(id, 'HIDDEN'); return s; };

    /** Blocks one video. A blocked video is never shown, whatever else is set. */
    self.block = function (id) {
      if (!R.isVideoId(id)) return null;
      var v = find(id), was = self.blockedIds.indexOf(id) >= 0;
      var step = { what: 'Blocked', title: v ? v.title : id, videoId: id, previous: v ? copy(v, {}) : null, wasBlocked: was };
      if (!was) self.blockedIds = self.blockedIds.concat([id]);
      save();
      return step;
    };
    self.unblock = function (id) {
      var v = find(id), was = self.blockedIds.indexOf(id) >= 0;
      var step = { what: 'Unblocked', title: v ? v.title : id, videoId: id, previous: v ? copy(v, {}) : null, wasBlocked: was };
      self.blockedIds = self.blockedIds.filter(function (x) { return x !== id; });
      save();
      return step;
    };
    /** Puts one video back exactly as it was before the step. */
    self.undo = function (step) {
      if (step.previous) {
        self.videos = find(step.videoId)
          ? self.videos.map(function (v) { return v.id === step.videoId ? step.previous : v; })
          : self.videos.concat([step.previous]);
      }
      var without = self.blockedIds.filter(function (x) { return x !== step.videoId; });
      self.blockedIds = step.wasBlocked ? without.concat([step.videoId]) : without;
      save();
    };

    /** Adds a blocked title word. False if the word is too short or already there. */
    self.addBlockedWord = function (raw) {
      var word = R.cleanWord(raw);
      if (!word || self.blockedWords.indexOf(word) >= 0) return false;
      self.blockedWords = self.blockedWords.concat([word]);
      save();
      return true;
    };
    self.removeBlockedWord = function (word) { self.blockedWords = self.blockedWords.filter(function (w) { return w !== word; }); save(); };

    self.setChannelMode = function (id, mode) {
      var m = mode === 'ALLOW_ALL' ? 'ALLOW_ALL' : 'REVIEW_EACH';
      self.channels = self.channels.map(function (c) { return c.id === id ? copy(c, { mode: m }) : c; });
      save();
    };
    /** All channels were checked for new uploads just now. */
    self.markChecked = function () { self.lastCheckAt = clock(); save(); };
    /** The whole list was gone through for Shorts and videos that cannot play (number = which round of rules). */
    self.markSwept = function (round) { self.swept = round; save(); };
    /** Removes these videos, whatever their status (ids: object with keys 'v:<id>'). Gives back how many went. */
    self.removeIds = function (ids) {
      var before = self.videos.length;
      self.videos = self.videos.filter(function (v) { return ids['v:' + v.id] !== true; });
      if (self.videos.length !== before) save();
      return before - self.videos.length;
    };

    /**
     * Videos found on a saved channel. New ones are saved as PENDING. Ones
     * already known keep their status, so a hidden video never comes back
     * by itself. Returns how many were new.
     */
    self.addPending = function (found) {
      var known = {}, now = clock(), fresh = [];
      self.videos.forEach(function (v) { known[v.id] = true; });
      (found || []).forEach(function (it) {
        if (!it || !R.isVideoId(it.id) || known[it.id]) return;
        if (R.unwanted(it)) return;      // Shorts, and videos that cannot play outside YouTube, never get into Review
        known[it.id] = true;
        fresh.push({ id: it.id, title: str(it.title), channelId: str(it.channelId), channelTitle: str(it.channelTitle), status: 'PENDING', addedAt: now, refreshedAt: now, kids: kidsOf(it.kids), seconds: R.cleanSeconds(it.seconds) });
      });
      if (fresh.length) { self.videos = self.videos.concat(fresh); save(); }
      return fresh.length;
    };

    /** New channels always start as "I review each". */
    self.addChannel = function (info) {
      if (!info || !str(info.id) || !str(info.uploadsId) || self.hasChannel(info.id)) return;
      var now = clock();
      self.channels = self.channels.concat([{ id: info.id, title: str(info.title), uploadsId: info.uploadsId, thumbUrl: str(info.thumbUrl), mode: 'REVIEW_EACH', addedAt: now, refreshedAt: now }]);
      save();
    };
    /** Removes the channel and its videos, except the ones the parent approved one by one. */
    self.removeChannel = function (id) {
      self.channels = self.channels.filter(function (c) { return c.id !== id; });
      // ALL of the channel's videos go with it, approved ones too (owner's choice, 2026-12-29).
      self.videos = self.videos.filter(function (v) { return v.channelId !== id; });
      save();
    };

    /** Videos whose channel is not in the saved channel list (left over from a removed channel, or added by their own link). */
    self.withoutChannel = function () {
      var ids = {}; self.channels.forEach(function (c) { ids['c:' + c.id] = true; });
      return self.videos.filter(function (v) { return ids['c:' + v.channelId] !== true; });
    };
    /** Removes them all, whatever their status. Gives back how many went. */
    self.removeWithoutChannel = function () {
      var gone = self.withoutChannel().map(function (v) { return v.id; });
      if (!gone.length) return 0;
      self.videos = self.videos.filter(function (v) { return gone.indexOf(v.id) < 0; });
      save();
      return gone.length;
    };

    /** Fresh titles from YouTube. Videos YouTube no longer returns are removed. */
    self.applyVideoRefresh = function (asked, found) {
      var byId = {}, now = clock();
      (found || []).forEach(function (f) { if (f && R.isVideoId(f.id)) byId[f.id] = f; });
      var out = [];
      self.videos.forEach(function (v) {
        if (asked.indexOf(v.id) < 0) { out.push(v); return; }
        var f = byId[v.id];
        if (!f) return;
        var seconds = R.cleanSeconds(f.seconds) >= 0 ? R.cleanSeconds(f.seconds) : R.cleanSeconds(v.seconds);
        if (R.isShort(seconds) || f.embed === 'NO') return;   // a Short, or it cannot play outside YouTube: it leaves the list
        out.push(copy(v, {
          title: str(f.title), channelId: str(f.channelId), channelTitle: str(f.channelTitle), refreshedAt: now, seconds: seconds,
          // An answer without the mark does not wipe out what we already know.
          kids: kidsOf(f.kids) !== 'UNKNOWN' ? kidsOf(f.kids) : v.kids
        }));
      });
      self.videos = out;
      save();
    };
    /** Every "Made for Kids" video: these must have no watch-history row. */
    self.kidsYesIds = function () { return self.videos.filter(function (v) { return v.kids === 'YES'; }).map(function (v) { return v.id; }); };

    /**
     * The list as a file, in the SAME format as the Android app's export.
     * It holds no API key, no PIN, no watch time and no history.
     */
    self.exportJson = function () {
      return JSON.stringify({
        poppyList: EXPORT_VERSION, exportedAt: clock(),
        videos: self.videos.map(function (v) { return { id: v.id, title: v.title, channelId: v.channelId, channelTitle: v.channelTitle, status: v.status, addedAt: v.addedAt }; }),
        channels: self.channels.map(function (c) { return { id: c.id, title: c.title, uploadsId: c.uploadsId, mode: c.mode, addedAt: c.addedAt }; }),
        blockedIds: self.blockedIds, blockedWords: self.blockedWords
      }, null, 2);
    };

    /**
     * Replaces the whole list with an imported one (from parseExport).
     * Imported videos count as "not checked yet", so they stay hidden until
     * YouTube has returned them again; and none of them is approved: after
     * the check they wait in Review for the parent.
     */
    self.replaceWith = function (backup) {
      self.videos = backup.videos; self.channels = backup.channels;
      self.blockedIds = backup.blockedIds; self.blockedWords = backup.blockedWords;
      self.lastCheckAt = 0; self.swept = 0;
      save();
    };

    /**
     * Takes over the list that came out of an exchange with the other phone
     * (share.js). Only ever called with data that opened with the family
     * code and passed share.js's check. Unlike a file, this CAN approve.
     */
    self.replaceShared = function (lists) {
      // What this phone alone knows (a video's length, how far back a channel was read) is not part
      // of the shared list: it is carried over here.
      var secs = {}, older = {};
      self.videos.forEach(function (v) { secs['v:' + v.id] = R.cleanSeconds(v.seconds); });
      self.channels.forEach(function (c) { older['c:' + c.id] = str(c.older); });
      self.videos = lists.videos.map(function (v) { return copy(v, { seconds: secs['v:' + v.id] === undefined ? -1 : secs['v:' + v.id] }); });
      self.channels = lists.channels.map(function (c) { return copy(c, { older: older['c:' + c.id] || '' }); });
      return finishShared(lists);
    };
    function finishShared(lists) {
      self.blockedIds = lists.blockedIds; self.blockedWords = lists.blockedWords;
      self.lastCheckAt = lists.lastCheckAt;
      save();
    }

    /** Videos whose "Made for Kids" mark or whose length is not known yet: to be asked from YouTube. */
    self.factsUnknownIds = function () { return self.videos.filter(function (v) { return v.kids === 'UNKNOWN' || R.cleanSeconds(v.seconds) < 0; }).map(function (v) { return v.id; }); };
    self.lengthUnknownIds = function () { return self.videos.filter(function (v) { return R.cleanSeconds(v.seconds) < 0; }).map(function (v) { return v.id; }); };
    self.has = function (id) { return find(id) !== null; };
    /** How far back the channel's uploads were read: '' = only the newest page, 'END' = everything, else the next page's token. */
    self.setOlder = function (channelId, token) {
      self.channels = self.channels.map(function (c) { return c.id !== channelId ? c : copy(c, { older: str(token) }); });
      save();
    };

    self.applyChannelRefresh = function (asked, found) {
      var byId = {}, now = clock();
      (found || []).forEach(function (f) { if (f && str(f.id)) byId[f.id] = f; });
      var out = [];
      self.channels.forEach(function (c) {
        if (asked.indexOf(c.id) < 0) { out.push(c); return; }
        var f = byId[c.id];
        if (!f) return;
        out.push(copy(c, { title: str(f.title), uploadsId: str(f.uploadsId) || c.uploadsId, thumbUrl: str(f.thumbUrl), refreshedAt: now }));
      });
      self.channels = out;
      save();
    };

    load();
  }

  /**
   * Looks for new uploads on every saved channel. latestUploads(uploadsId)
   * returns a promise of videos. A channel that fails changes nothing, and
   * then the check is not recorded as done.
   */
  function checkUploads(library, latestUploads) {
    var added = 0, failed = [], channels = library.channels.slice(), i = 0;
    function next() {
      if (i >= channels.length) {
        if (failed.length === 0) library.markChecked();
        return { channelsChecked: channels.length, channelsFailed: failed, newVideos: added, complete: failed.length === 0 };
      }
      var channel = channels[i++];
      return Promise.resolve().then(function () { return latestUploads(channel.uploadsId); }).then(function (found) {
        // Only videos that really belong to this channel.
        added += library.addPending((found || []).filter(function (v) { return v && v.channelId === channel.id; }));
      }, function () { failed.push(channel.title); }).then(next);
    }
    return Promise.resolve().then(next);
  }

  var EXPORT_VERSION = 1;
  /**
   * Reads an exported file (Android's or this app's). Anything damaged = null,
   * and then nothing is changed. A FILE NEVER APPROVES: "APPROVED" becomes
   * waiting, every channel becomes "I review each"; hidden and blocked stay.
   * refreshedAt = 0: every video must come back from YouTube before it can show.
   */
  function parseExport(text, now) {
    try {
      var root = JSON.parse(text);
      if (!root || typeof root !== 'object' || root.poppyList !== EXPORT_VERSION) throw new Error('version');
      if (!Array.isArray(root.videos) || !Array.isArray(root.channels) || !Array.isArray(root.blockedIds) || !Array.isArray(root.blockedWords)) throw new Error('bad file');
      var seen = {}, videos = [];
      root.videos.forEach(function (o) {
        if (!o || typeof o !== 'object') throw new Error('bad video');
        var id = mustStr(o.id);
        if (!R.isVideoId(id)) throw new Error('bad video id');
        var st = mustStr(o.status);
        var status = (st === 'APPROVED' || st === 'PENDING') ? 'PENDING' : 'HIDDEN';
        var v = { id: id, title: mustStr(o.title), channelId: str(o.channelId), channelTitle: str(o.channelTitle), status: status,
          addedAt: typeof o.addedAt === 'number' && isFinite(o.addedAt) ? o.addedAt : now, refreshedAt: 0, kids: 'UNKNOWN' };
        if (!seen[id]) { seen[id] = true; videos.push(v); }
      });
      var seenC = {}, channels = [];
      root.channels.forEach(function (o) {
        if (!o || typeof o !== 'object') throw new Error('bad channel');
        var id = mustStr(o.id), uploads = mustStr(o.uploadsId);
        if (!id.trim() || !uploads.trim()) throw new Error('bad channel');
        var c = { id: id, title: mustStr(o.title), uploadsId: uploads, thumbUrl: '', mode: 'REVIEW_EACH',
          addedAt: typeof o.addedAt === 'number' && isFinite(o.addedAt) ? o.addedAt : now, refreshedAt: 0 };
        if (!Object.prototype.hasOwnProperty.call(seenC, id)) { seenC[id] = true; channels.push(c); }
      });
      var ids = [], words = [];
      root.blockedIds.forEach(function (x) { mustStr(x); if (R.isVideoId(x) && ids.indexOf(x) < 0) ids.push(x); });
      root.blockedWords.forEach(function (x) { var w = R.cleanWord(mustStr(x)); if (w !== null && words.indexOf(w) < 0) words.push(w); });
      return { videos: videos, channels: channels, blockedIds: ids, blockedWords: words };
    } catch (e) { return null; }
  }

  return { Library: Library, checkUploads: checkUploads, parseExport: parseExport };
});
