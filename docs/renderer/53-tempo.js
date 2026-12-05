// 53-tempo.js
// Tempo ved bordet (lib/tempo.js): i "Rolig" holder kørslen en kort pause, når en stol har svaret, før den næste går i gang.
// Pausen ligger efter alle de steder, hvor bordet venter på dig, så dine spørgsmål aldrig forsinkes. Stop afbryder den straks.

  var tempoPause = window.RundbordTempo.createPause();

  function boardTempo() {
    return window.RundbordTempo.effective(currentBoard().tempo, tableViewMode());
  }

  // Under pausen viser stolene overdragelsen ("Afleverer"/"Modtager"), og statuslinjen siger, hvorfor der ventes.
  // Returnerer et løfte med "go" eller "stop".
  function tempoBeforeSeat(fromSeat, toSeat) {
    var ms = window.RundbordTempo.pauseMs(currentBoard().tempo, tableViewMode());
    if (!ms) return Promise.resolve("go");
    var view = runView;
    var statusEl = document.getElementById("runStatus");
    var before = statusEl.textContent;
    view.handoff = { fromId: fromSeat.id, toId: toSeat.id };
    renderSeats();
    updateRunUI(t("tempoWaitStatus", { from: fromSeat.name, to: toSeat.name }));
    return tempoPause.wait(ms).then(function (result) {
      view.handoff = null;
      if (result === "go") {
        updateRunUI(before);
        renderSeats();
      }
      return result;
    });
  }

  // Valget står under bordets visning i indstillingerne og gemmes med bordet. Uden eget valg følger det visningen.
  function renderTempoSwitch() {
    var wrap = document.getElementById("tempoSwitch");
    if (!wrap || !store) return;
    var now = boardTempo();
    var chosen = window.RundbordTempo.normalize(currentBoard().tempo);
    var labels = { normal: t("tempoNormal"), calm: t("tempoCalm") };
    wrap.innerHTML =
      '<span class="vs-auto">' + escapeHtml(chosen ? "" : t("tempoDefault")) + "</span>" +
      '<span class="vs-seg">' +
      ["normal", "calm"]
        .map(function (o) {
          return '<button type="button" data-tempo="' + o + '" aria-pressed="' + (now === o) + '" title="' + escapeHtml(t("tempoTitle", { tempo: labels[o] })) + '">' + escapeHtml(labels[o]) + "</button>";
        })
        .join("") +
      "</span>";
    Array.prototype.forEach.call(wrap.querySelectorAll("button"), function (btn) {
      btn.addEventListener("click", function () {
        window.rundbord.updateBoard(store.activeBoardId, { tempo: btn.getAttribute("data-tempo") }).then(function (s) {
          store = s;
          renderTempoSwitch();
        });
      });
    });
  }
