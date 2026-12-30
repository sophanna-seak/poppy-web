/*
 * Poppy web app: marks the page with the one look, "Granite", before
 * anything is drawn. The colours are in app.css. (Until 2026-12-30 there
 * were five themes to choose from; a saved choice is now ignored.)
 */
(function () {
  'use strict';
  var THEMES = { GRANITE: '#E9E3E6' };
  window.PoppyTheme = {
    THEMES: THEMES,
    apply: function () {
      document.documentElement.setAttribute('data-theme', 'GRANITE');
      var m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content', THEMES.GRANITE);
    }
  };
  window.PoppyTheme.apply();
})();
