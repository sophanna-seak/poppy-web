/*
 * Poppy web app: talks to the YouTube Data API v3. Used only from Parent
 * Mode and for refreshing saved titles. Nothing here can approve a video.
 *
 * The key is sent in a header (never in the address), the page's address
 * is sent only as far as the site name (Google needs it to accept a key
 * that is limited to this website), and no cookies are sent.
 */
(function (root) {
  'use strict';
  var R = root.PoppyRules;
  var BASE = 'https://youtube.googleapis.com/youtube/v3';
  var TIMEOUT_MS = 15000;

  /** A problem we can explain to the parent in plain words. */
  function ApiProblem(message) { this.name = 'ApiProblem'; this.message = message; }
  ApiProblem.prototype = Object.create(Error.prototype);

  function items(rootObj) { return rootObj && Array.isArray(rootObj.items) ? rootObj.items.filter(function (x) { return x && typeof x === 'object'; }) : []; }
  function s(x) { return typeof x === 'string' ? x : ''; }

  /** search.list gives titles with HTML codes like &amp;. Turn them back into normal text (never run as a page). */
  function unescapeHtml(text) {
    try { return new DOMParser().parseFromString('<!doctype html><body>' + s(text), 'text/html').body.textContent || ''; }
    catch (e) { return s(text); }
  }

  function explain(code, body) {
    var error = null;
    try { error = JSON.parse(body).error || null; } catch (e) {}
    var reason = error && Array.isArray(error.errors) && error.errors[0] ? s(error.errors[0].reason) : '';
    var message = error ? s(error.message) : '';
    var low = message.toLowerCase();
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') return 'Today\'s free YouTube allowance is used up. It starts again tomorrow.';
    if (reason === 'keyInvalid' || low.indexOf('api key not valid') >= 0) return 'YouTube says the API key is not valid. Check it in Settings.';
    if (low.indexOf('blocked') >= 0 || low.indexOf('referer') >= 0 || low.indexOf('referrer') >= 0)
      return 'YouTube refused the key for this website. Check the key\'s website restriction in Google Cloud. It must allow: ' + location.origin + '/*';
    if (reason === 'accessNotConfigured' || low.indexOf('has not been used') >= 0 || low.indexOf('disabled') >= 0)
      return '"YouTube Data API v3" is not turned on for this key\'s project in Google Cloud.';
    if (reason === 'playlistNotFound') return 'YouTube could not find that playlist.';
    return 'YouTube refused the request (error ' + code + '). ' + message.slice(0, 160);
  }

  /** getKey(): the saved key, or null. */
  function YouTubeApi(getKey) {
    function get(path, params, overrideKey) {
      var apiKey = overrideKey || getKey();
      if (!apiKey) return Promise.reject(new ApiProblem('No API key yet. Enter it in Settings.'));
      var query = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
      var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, TIMEOUT_MS);
      return fetch(BASE + '/' + path + '?' + query, {
        method: 'GET', headers: { 'Accept': 'application/json', 'X-Goog-Api-Key': apiKey },
        credentials: 'omit', cache: 'no-store', redirect: 'error',
        referrerPolicy: 'strict-origin-when-cross-origin', signal: ctl.signal
      }).then(function (res) {
        return res.text().then(function (body) {
          if (!res.ok) { var problem = new ApiProblem(explain(res.status, body)); problem.notFound = res.status === 404; throw problem; }
          try { var parsed = JSON.parse(body); if (!parsed || typeof parsed !== 'object') throw 0; return parsed; }
          catch (e) { throw new ApiProblem('YouTube sent an answer Poppy could not read.'); }
        });
      }, function () {
        throw new ApiProblem('Could not reach YouTube. Check the internet connection.');
      }).then(function (v) { clearTimeout(timer); return v; }, function (e) {
        clearTimeout(timer);
        throw (e instanceof ApiProblem) ? e : new ApiProblem('Could not reach YouTube. Check the internet connection.');
      });
    }

    function chunks(ids) { var out = []; for (var i = 0; i < ids.length; i += 50) out.push(ids.slice(i, i + 50)); return out; }
    function inTurn(list, job) {
      var all = [];
      return list.reduce(function (p, part) { return p.then(function () { return job(part); }).then(function (got) { all = all.concat(got); }); }, Promise.resolve()).then(function () { return all; });
    }

    /** search.list. Only 100 calls a day are allowed, so it runs only when the parent presses Search. */
    this.search = function (query) {
      return get('search', { part: 'snippet', type: 'video', safeSearch: 'strict', maxResults: '25', q: query }).then(function (rootObj) {
        return items(rootObj).map(function (item) {
          var id = item.id && item.id.videoId, sn = item.snippet;
          if (!sn || !R.isVideoId(id)) return null;
          return { id: id, title: unescapeHtml(sn.title), channelId: s(sn.channelId), channelTitle: unescapeHtml(sn.channelTitle), kids: 'UNKNOWN', seconds: -1 };
        }).filter(Boolean);
      });
    };

    /** videos.list. 1 unit for up to 50 ids. "status" carries status.madeForKids, "contentDetails" the length. */
    this.videos = function (ids) {
      return inTurn(chunks(ids), function (part) {
        return get('videos', { part: 'snippet,status,contentDetails', id: part.join(','), maxResults: '50' }).then(function (rootObj) {
          return items(rootObj).map(function (item) {
            var sn = item.snippet;
            if (!sn || !R.isVideoId(item.id)) return null;
            var st = item.status;
            var kids = (!st || typeof st.madeForKids !== 'boolean') ? 'UNKNOWN' : st.madeForKids ? 'YES' : 'NO';
            var seconds = R.durationSeconds(item.contentDetails ? item.contentDetails.duration : undefined);
            // status.embeddable: false = the owner does not allow the video to play outside YouTube.
            var embed = (!st || typeof st.embeddable !== 'boolean') ? 'UNKNOWN' : st.embeddable ? 'YES' : 'NO';
            return { id: item.id, title: s(sn.title), channelId: s(sn.channelId), channelTitle: s(sn.channelTitle), kids: kids, seconds: seconds, embed: embed };
          }).filter(Boolean);
        });
      });
    };

    function channels(selector) {
      var params = { part: 'snippet,contentDetails', maxResults: '50' };
      Object.keys(selector).forEach(function (k) { params[k] = selector[k]; });
      return get('channels', params).then(function (rootObj) {
        return items(rootObj).map(function (item) {
          var sn = item.snippet, id = s(item.id);
          var uploads = item.contentDetails && item.contentDetails.relatedPlaylists ? s(item.contentDetails.relatedPlaylists.uploads) : '';
          if (!sn || !id.trim() || !uploads.trim()) return null;
          var thumb = sn.thumbnails && sn.thumbnails.default ? s(sn.thumbnails.default.url) : '';
          return { id: id, title: s(sn.title), uploadsId: uploads, thumbUrl: thumb };
        }).filter(Boolean);
      });
    }
    /** channels.list. 1 unit. Gives the channel's "uploads" playlist. */
    this.channelsById = function (ids) { return inTurn(chunks(ids), function (part) { return channels({ id: part.join(',') }); }); };
    this.channelByHandle = function (handle) { return channels({ forHandle: handle }).then(function (l) { return l[0] || null; }); };
    this.channelByUsername = function (name) { return channels({ forUsername: name }).then(function (l) { return l[0] || null; }); };

    /** playlistItems.list. 1 unit per page of up to 50. This is how a channel's uploads are read (never search). */
    this.playlistItems = function (playlistId, pageToken) {
      var params = { part: 'snippet', maxResults: '50', playlistId: playlistId };
      if (pageToken) params.pageToken = pageToken;
      return get('playlistItems', params).then(function (rootObj) {
        var videos = items(rootObj).map(function (item) {
          var sn = item.snippet;
          if (!sn) return null;
          var id = sn.resourceId && sn.resourceId.videoId, owner = s(sn.videoOwnerChannelId);
          // Private and deleted videos have no owner. Skip them.
          if (!R.isVideoId(id) || !owner.trim()) return null;
          return { id: id, title: s(sn.title), channelId: owner, channelTitle: s(sn.videoOwnerChannelTitle), kids: 'UNKNOWN', seconds: -1 };
        }).filter(Boolean);
        return { videos: videos, nextPageToken: s(rootObj.nextPageToken).trim() || null };
      });
    };
    /**
     * The ids of a channel's Shorts, read from the channel's own Shorts list (see rules.js
     * shortsListId), up to 20 pages = 1000 Shorts. A channel without Shorts has no such list:
     * that gives an empty answer. Any other problem fails, so nothing is added by mistake.
     */
    this.shortIds = function (channelId) {
      var listId = R.shortsListId(channelId), self = this, found = {}, pages = 0;
      if (!listId) return Promise.resolve(found);
      function page(token) {
        return self.playlistItems(listId, token).then(function (p) {
          p.videos.forEach(function (v) { found['v:' + v.id] = true; });
          pages++;
          return (p.nextPageToken && pages < 20) ? page(p.nextPageToken) : found;
        });
      }
      return page(null).catch(function (e) { if (e && e.notFound) return found; throw e; });
    };
    this.latestUploads = function (uploadsId) { return this.playlistItems(uploadsId).then(function (p) { return p.videos; }); }.bind(this);

    /** One cheap request (1 unit) to see whether the key is accepted. */
    this.testKey = function (apiKey) { return get('videos', { part: 'id', id: 'jNQXAC9IVRw' }, apiKey).then(function () { return true; }); };
  }

  root.PoppyApi = { YouTubeApi: YouTubeApi, ApiProblem: ApiProblem };
})(this);
