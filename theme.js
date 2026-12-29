/*
 * Poppy web app: sets the saved theme before anything is drawn, so the
 * page does not flash in another colour. The look itself is in app.css;
 * the choosing is in app.js. Unknown or unreadable = Blush.
 */
(function () {
  'use strict';
  var THEMES = { BLUSH: '#FFE8EE', OAT: '#F3E7D9', DUN: '#D8C7B5', DARK: '#231C1F', GRANITE: '#E9E3E6' };
  var theme = 'BLUSH';
  try { var o = JSON.parse(localStorage.getItem('poppy_look') || 'null'); if (o && Object.prototype.hasOwnProperty.call(THEMES, o.theme)) theme = o.theme; } catch (e) {}
  window.PoppyTheme = {
    THEMES: THEMES,
    apply: function (name) {
      if (!Object.prototype.hasOwnProperty.call(THEMES, name)) name = 'BLUSH';
      document.documentElement.setAttribute('data-theme', name);
      var m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content', THEMES[name]);
    }
  };
  window.PoppyTheme.apply(theme);
})();
