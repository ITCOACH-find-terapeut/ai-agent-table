// Tempoet ved bordet: "normal" eller "calm" (Rolig). Rolig holder en kort pause i kørslen, når en stol har svaret, før den næste går i gang,
// så et menneske kan nå at følge med. Pausen er rigtig (kørslen venter), så stole, skilte og samtale altid viser det samme.
// Ren logik uden DOM. window.RundbordTempo i appen, require() i node-tests.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RundbordTempo = factory();
})(typeof window !== "undefined" ? window : this, function () {
  var CALM_MS = 2000;

  // Brugerens gemte valg, eller null, når der ikke er valgt noget.
  function normalize(v) {
    return v === "normal" || v === "calm" ? v : null;
  }

  // Uden eget valg er 3D-bordet roligt, og 2D-visningerne kører i normalt tempo. viewMode er den visning, der faktisk tegnes.
  function effective(stored, viewMode) {
    return normalize(stored) || (viewMode === "3d" ? "calm" : "normal");
  }

  function pauseMs(stored, viewMode) {
    return effective(stored, viewMode) === "calm" ? CALM_MS : 0;
  }

  // Én pause ad gangen, som kan afbrydes med det samme. wait(ms) giver "go", når tiden er gået, og "stop", hvis den blev afbrudt.
  // timers: { set, clear } (kun til tests; ellers setTimeout/clearTimeout).
  function createPause(timers) {
    var set = (timers && timers.set) || function (fn, ms) { return setTimeout(fn, ms); };
    var clear = (timers && timers.clear) || function (id) { clearTimeout(id); };
    var current = null; // { timer, resolve }

    function settle(result) {
      var c = current;
      if (!c) return;
      current = null;
      if (result === "stop") clear(c.timer);
      c.resolve(result);
    }

    return {
      wait: function (ms) {
        settle("stop"); // en ny pause afløser en gammel, så ingen bliver hængende
        if (!(ms > 0)) return Promise.resolve("go");
        return new Promise(function (resolve) {
          var mine = { resolve: resolve, timer: null };
          current = mine;
          mine.timer = set(function () {
            if (current === mine) settle("go");
          }, ms);
        });
      },
      cancel: function () {
        settle("stop");
      },
      isWaiting: function () {
        return Boolean(current);
      },
    };
  }

  return { CALM_MS: CALM_MS, normalize: normalize, effective: effective, pauseMs: pauseMs, createPause: createPause };
});
