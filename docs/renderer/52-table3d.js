// 52-table3d.js
// Bindeleddet til visningen "3D (prøve)": appens signaler ind, scenen (lib/sceneview.js) til tegneren (51-scene3d.js), og HTML-laget oven på.
// Stolene, bordets midte og pilemærkerne mellem stolene er de samme HTML-elementer som i 2D, bare lagt, hvor tegneren siger. Taleboblen er
// også HTML. Intet kræver et klik i selve 3D-scenen.
// Kan 3D ikke vises, viser bordet en 2D-visning, og indstillingerne siger hvorfor.

  var table3d = {
    drawer: null,
    canvas: null,
    scene: null, // seneste scenebeskrivelse
    loading: false,
    failed: false, // biblioteket kunne ikke hentes, eller grafikken gik tabt
    webgl: null, // null = ikke undersøgt
    calls: {}, // stol-id → antal modelkald i gang lige nu
    observer: null,
    motionQuery: null,
    size: "",
  };

  // ---------------- Signaler fra appen ----------------
  // Et kald er "i gang", fra forespørgslen sendes til modellen (efter Beskyttelsens valg), til svaret eller fejlen er kommet.
  function noteSeatCallStart(seatId) {
    // Et nyt kald uden for en kørsel afløser "stoppet": der sker noget ved bordet igen.
    if (!runActive) runView.stopped = false;
    table3d.calls[seatId] = (table3d.calls[seatId] || 0) + 1;
    updateTable3d();
  }

  function noteSeatCallEnd(seatId) {
    if (table3d.calls[seatId] > 1) table3d.calls[seatId] -= 1;
    else delete table3d.calls[seatId];
    updateTable3d();
  }

  // Ventepunkter, som 2D-bordets stoletilstand ikke kender: kuverten og Beskyttelsens spørgsmål. Pause, kontrol og valg af næste læses i seatViewContext.
  function table3dAwaiting() {
    if (typeof envelopePending !== "undefined" && envelopePending) return { kind: "envelope", seatId: envelopePending.toId };
    if (typeof shieldReviewResolve === "function") return { kind: "shield", seatId: shieldReviewSeatId };
    return null;
  }

  // En hændelse fra bordets log bliver til en kort engangsbevægelse (eller ingenting).
  function table3dEvent(type, seatId, data) {
    if (!table3d.drawer || !table3d.scene) return;
    var cues = window.RundbordSceneView.cuesFor({ type: type, seatId: seatId, data: data || {} }, table3d.scene);
    if (cues.length) table3d.drawer.play(cues);
  }

  // ---------------- Kan 3D vises? ----------------
  function table3dHasWebgl() {
    if (table3d.webgl === null) {
      try {
        var c = document.createElement("canvas");
        var gl = c.getContext("webgl2");
        table3d.webgl = Boolean(gl);
        var lose = gl && gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      } catch (e) {
        table3d.webgl = false;
      }
    }
    return table3d.webgl;
  }

  function table3dOffered() {
    return !(window.rundbord && window.rundbord.no3d); // webudgaven har ikke 3D i denne udgave
  }

  // Returnerer null, når 3D kan tegnes nu, ellers en grund: web | no-seats | too-many-seats | no-webgl | failed | loading
  function table3dBlocker() {
    if (!table3dOffered()) return "web";
    var n = currentBoard().seats.length;
    if (!n) return "no-seats";
    if (n > window.RundbordSceneView.MAX_SEATS) return "too-many-seats";
    if (!table3dHasWebgl()) return "no-webgl";
    if (table3d.failed) return "failed";
    if (!window.THREE) {
      loadTable3dLibrary();
      return "loading";
    }
    return null;
  }

  function table3dBlockedText(reason, modeLabel) {
    var key = { "no-seats": "table3dNoSeats", "too-many-seats": "table3dTooMany", "no-webgl": "table3dNoWebgl", failed: "table3dFailed", loading: "table3dLoading" }[reason];
    return key ? t(key, { mode: String(modeLabel).toLowerCase(), max: window.RundbordSceneView.MAX_SEATS }) : "";
  }

  // Besked under bordet, når 3D er valgt, men ikke kan vises: hvorfor, hvad der vises i stedet, og (efter en fejl) mulighed for at prøve igen.
  function renderTable3dNotice() {
    var note = document.getElementById("table3dNotice");
    if (!note) return;
    var reason = tableViewState.blocked;
    var text = reason && reason !== "loading" && reason !== "no-seats" ? table3dBlockedText(reason, t({ round: "tableViewRound", compact: "tableViewCompact", list: "tableViewList" }[tableViewMode()] || "tableViewRound")) : "";
    var retry = reason === "failed" || reason === "no-webgl";
    note.hidden = !text;
    var line = document.getElementById("table3dNoticeText");
    if (line.textContent !== text) line.textContent = text; // uændret tekst læses ikke op igen
    document.getElementById("table3dRetryBtn").hidden = !retry;
  }

  function retryTable3d() {
    table3d.failed = false;
    table3d.webgl = null;
    applyTableView(true);
  }

  // 3D-biblioteket hentes først, når nogen vælger 3D, så 2D ikke bliver tungere.
  function loadTable3dLibrary() {
    if (table3d.loading || window.THREE) return;
    table3d.loading = true;
    var s = document.createElement("script");
    s.src = "vendor/three/three.vendor.js";
    s.onload = function () {
      table3d.loading = false;
      if (!window.THREE) table3d.failed = true;
      applyTableView(true);
    };
    s.onerror = function () {
      table3d.loading = false;
      table3d.failed = true;
      s.remove();
      applyTableView(true);
    };
    document.head.appendChild(s);
  }

  // ---------------- Scenen ----------------
  function table3dScene() {
    var board = currentBoard();
    var viewCtx = seatViewContext(board, computeOpenNeeds());
    return window.RundbordSceneView.sceneView({
      seats: board.seats,
      view: viewCtx,
      run: {
        callingSeatIds: Object.keys(table3d.calls),
        awaiting: table3dAwaiting(),
        stopped: runView.stopped,
      },
      board: { projectName: board.projectName, githubUrl: board.githubUrl, seatCount: board.seats.length },
      centreCtx: centreContext(board),
      io: ioState,
      readerCount: board.seats.filter(function (s) {
        return s.readsIn;
      }).length,
    });
  }

  function table3dReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  // Stolens farve fra den samme CSS-variabel, 2D-bordet bruger.
  function table3dColor(key) {
    var probe = document.createElement("span");
    probe.style.color = seatColorVar(key || "slate");
    document.body.appendChild(probe);
    var c = getComputedStyle(probe).color;
    probe.remove();
    return /^rgb/.test(c) ? c : "#3d5a73";
  }

  // Opdaterer tegningen og ordene på skiltene uden at bygge stolene om (så fokus og forhåndsvisning ikke forstyrres).
  function updateTable3d() {
    if (!table3d.drawer || tableViewMode() !== "3d") return;
    var sc = table3dScene();
    if (!sc.supported) return;
    table3d.scene = sc;
    table3d.drawer.setScene(sc, { reducedMotion: table3dReducedMotion() });
    labelTable3d(sc);
    var box = document.getElementById("tableBox");
    box.setAttribute("data-phase", sc.phase);
    box.setAttribute("data-motion", sc.motion);
    renderTable3dCaption();
    if (table3d.size) placeTable3dOverlay(box, table3d.drawer.anchors());
  }

  // ---------------- Taleboblen: nyeste svar, eller at bordet venter på dig ----------------
  // Den ligger i det rolige felt nederst i scenen (over hovederne står navneskiltene). Samtalen har hele svaret.
  var TABLE3D_WAIT_PANELS = { check: "checkPanel", pause: "pausePanel", envelope: "envelopePanel", shield: "shieldReviewPanel", route: "routePanel" };

  function table3dCaptionModel() {
    var board = currentBoard();
    var ball = table3d.scene ? table3d.scene.ball : null;
    var panelId = ball ? TABLE3D_WAIT_PANELS[ball.kind] : null;
    var panel = panelId ? document.getElementById(panelId) : null;
    var msg = window.RundbordSceneView.captionMessage({
      messages: board.messages,
      runActive: runActive && runView.boardId === store.activeBoardId,
      runReplyId: runView.replyId,
      since: latestTaskStartAt(),
      seatIds: board.seats.map(function (s) { return s.id; }),
    });
    var seat = msg ? seatById(msg.seatId) : null;
    var line = msg ? window.RundbordSceneView.replyLine(shieldRestoreText(parseNeedsSummary(msg.text) ? stripNeedsSummary(msg.text) : String(msg.text || ""))) : "";
    var waiting = Boolean(panel && !panel.hidden);
    var waitSeat = waiting && ball.seatId ? seatById(ball.seatId) : null;
    if (!waiting && !(seat && line)) return null;
    return {
      waiting: waiting,
      panelId: waiting ? panelId : "",
      name: waiting ? (waitSeat ? waitSeat.name : "") : seat.name,
      color: waiting ? (waitSeat ? waitSeat.color : "") : seat.color,
      line: waiting ? "" : line,
      msgId: msg ? msg.id : "",
    };
  }

  function renderTable3dCaption() {
    var box = document.getElementById("tableBox");
    if (!box || !table3d.drawer || !table3d.scene) return;
    var el = box.querySelector(".t3d-caption");
    var m = table3dCaptionModel();
    if (!m) {
      if (el) el.remove();
      return;
    }
    var key = JSON.stringify([store.locale, m]); // sproget hører med, ellers bliver gamle knaptekster stående
    // Samme indhold tegnes ikke om, så fokus på en knap i boblen bliver stående.
    if (el && el.getAttribute("data-key") === key) return;
    if (!el) {
      el = document.createElement("div");
      el.className = "t3d-caption";
      el.setAttribute("role", "group");
      box.appendChild(el);
    }
    var focused = el.contains(document.activeElement) ? table3dFocusKey() : null;
    el.setAttribute("data-key", key);
    el.classList.toggle("waiting", m.waiting);
    el.setAttribute("aria-label", m.waiting ? t("table3dWaitingYou") : t("table3dCaptionLabel", { seat: m.name }));
    el.style.setProperty("--seat-color", m.color ? seatColorVar(m.color) : "var(--attn)");
    var text = m.waiting
      ? "<strong>" + escapeHtml(t("table3dWaitingYou")) + "</strong>" + (m.name ? " · " + escapeHtml(m.name) : "")
      : "<strong>" + escapeHtml(m.name) + ":</strong> " + escapeHtml(m.line);
    el.innerHTML =
      '<p class="t3d-caption-text">' + text + "</p>" +
      '<span class="t3d-caption-btns">' +
      (m.waiting ? '<button type="button" class="t3d-goto">' + escapeHtml(t("table3dGoToChoice")) + "</button>" : "") +
      (m.msgId ? '<button type="button" class="t3d-read">' + escapeHtml(t("table3dReadReply")) + "</button>" : "") +
      "</span>";
    var go = el.querySelector(".t3d-goto");
    if (go) go.addEventListener("click", function () { focusTable3dChoice(m.panelId); });
    var read = el.querySelector(".t3d-read");
    if (read) read.addEventListener("click", function () { switchToFullLogAndJump(m.msgId); });
    restoreTable3dFocus(focused);
  }

  // Fokus sættes på selve panelet, ikke på en knap, så et ekstra tryk på Enter ikke kommer til at afgøre noget.
  function focusTable3dChoice(panelId) {
    var panel = document.getElementById(panelId);
    if (!panel || panel.hidden) return;
    panel.setAttribute("tabindex", "-1");
    panel.scrollIntoView({ behavior: table3dReducedMotion() ? "auto" : "smooth", block: "center" });
    panel.focus({ preventScroll: true });
  }

  // ---------------- Overdragelserne: de samme pilemærker og det samme panel som i 2D ----------------
  function buildTable3dHandoffs(box) {
    Array.prototype.forEach.call(box.querySelectorAll(".handoff-chip"), function (el) {
      el.remove();
    });
    var board = currentBoard();
    if (board.seats.length < 2) return;
    var pos = {};
    board.seats.forEach(function (s) {
      pos[s.id] = { x: 50, y: 50 };
    });
    var order = (runView.boardId === store.activeBoardId && (runActive || runView.finished) && runView.order.length ? runView.order : board.seats).filter(function (s) {
      return pos[s.id];
    });
    box.insertAdjacentHTML("beforeend", handoffChipsHtml(handoffEdges(order, pos), pos, box.clientWidth, box.clientHeight));
    bindHandoffLinks(box);
  }

  function placeTable3dChips(box, a) {
    var chips = Array.prototype.slice.call(box.querySelectorAll(".handoff-chip"));
    if (!chips.length) return;
    var base = box.getBoundingClientRect();
    var obstacles = Array.prototype.slice
      .call(box.querySelectorAll(".seat-3d .coaster, #plaque, .t3d-caption, .seat-3d-add .seat-empty"))
      .map(function (el) {
        var r = el.getBoundingClientRect();
        return { x: r.left - base.left - box.clientLeft + r.width / 2, y: r.top - base.top - box.clientTop + r.height / 2, w: r.width, h: r.height };
      });
    var edges = chips.map(function (c) {
      return { from: c.getAttribute("data-from"), to: c.getAttribute("data-to") };
    });
    var spots = window.RundbordSceneView.placeChips(edges, a.plates, a.centre, obstacles, { w: box.clientWidth, h: box.clientHeight }, 24);
    chips.forEach(function (c, i) {
      if (!spots[i]) return;
      c.style.left = spots[i].x + "px";
      c.style.top = spots[i].y + "px";
      var svg = c.querySelector("svg");
      if (svg) svg.style.transform = "rotate(" + spots[i].angle + "deg)";
    });
  }

  // Skilte og midte først, derefter pilemærkerne i de huller, der er tilbage.
  function placeTable3dOverlay(box, a) {
    placeTable3dTags(box, a, box.clientWidth);
    var plaque = document.getElementById("plaque");
    var caption = box.querySelector(".t3d-caption");
    var floor = box.clientHeight - (caption ? caption.offsetHeight + 10 : 8);
    // midten holdes inden for scenen og fri af boblen, også når scenen er lav
    plaque.style.top = Math.min(floor - plaque.offsetHeight / 2, a.centre.y) + "px";
    placeTable3dChips(box, a);
  }

  // Symbolrækken under et skilt vises ved mus og fokus; ved scenens kant skubbes den ind, så den ikke skæres af.
  function keepTable3dIconsInside(seatEl) {
    var box = document.getElementById("tableBox");
    var row = seatEl.querySelector(".seat-icons");
    if (!row || !box) return;
    row.style.marginLeft = "";
    var r = row.getBoundingClientRect();
    if (!r.width) return;
    var b = box.getBoundingClientRect();
    var shift = r.left < b.left + 4 ? b.left + 4 - r.left : r.right > b.right - 4 ? b.right - 4 - r.right : 0;
    if (shift) row.style.marginLeft = shift + "px";
  }

  function bindTable3dIcons(box) {
    if (box._t3dIconsBound) return;
    box._t3dIconsBound = true;
    ["mouseover", "focusin"].forEach(function (type) {
      box.addEventListener(type, function (e) {
        var s = e.target && e.target.closest ? e.target.closest(".seat-3d") : null;
        if (s && !(e.target.closest(".seat-icons"))) setTimeout(function () { keepTable3dIconsInside(s); }, 0);
      });
    });
  }

  // Skiltet skal sige det samme, som robotten viser. 2D-tilstanden kender hverken ventetid på kuverten og Beskyttelsen eller en stoppet kørsel.
  function labelTable3d(sc) {
    var ball = sc.ball;
    var extra = ball && (ball.kind === "envelope" || ball.kind === "shield") ? ball.seatId : null;
    Array.prototype.forEach.call(document.querySelectorAll("#tableBox .seat-3d"), function (el) {
      var coaster = el.querySelector(".coaster");
      var word = el.querySelector(".status-word");
      if (!coaster || !word) return;
      var id = el.getAttribute("data-seat-id");
      var override = sc.phase === "stopped" ? t("table3dStopped") : id === extra ? t("table3dWaitingYou") : "";
      // 2D-ordene gemmes, så de kommer tilbage, når der ikke længere er noget at skrive over dem
      if (!word.hasAttribute("data-plain")) {
        word.setAttribute("data-plain", word.textContent);
        coaster.setAttribute("data-plain-label", coaster.getAttribute("aria-label") || "");
      }
      word.textContent = override || word.getAttribute("data-plain");
      var seat = sc.seats.filter(function (s) { return s.id === id; })[0];
      coaster.setAttribute("aria-label", override && seat ? seat.name + ": " + override : coaster.getAttribute("data-plain-label"));
      el.classList.toggle("waiting-you", Boolean(ball) && ball.seatId === id);
      el.classList.toggle("stopped-3d", sc.phase === "stopped");
    });
  }

  // Hvert skilt lægges over sit hoved. Støder det ind i et, der allerede ligger der, flyttes det op (eller ned, hvis der ikke er plads opad).
  function placeTable3dTags(box, a, w) {
    var placed = [];
    Array.prototype.slice
      .call(box.querySelectorAll(".seat-3d"))
      .map(function (el) {
        return { el: el, p: a.seats[el.getAttribute("data-seat-id")] };
      })
      .filter(function (x) {
        return x.p;
      })
      .sort(function (x, y) {
        return y.p.y - x.p.y; // forreste (nederste) først; de bageste viger opad
      })
      .forEach(function (x) {
        var tw = x.el.offsetWidth;
        var th = x.el.offsetHeight;
        var left = Math.max(tw / 2 + 4, Math.min(w - tw / 2 - 4, x.p.x));
        var top = Math.max(th / 2 + 4, x.p.y - th / 2); // elementet er centreret om sit punkt
        var hit = function (at) {
          return placed.filter(function (o) {
            return Math.abs(o.left - left) < (o.w + tw) / 2 + 2 && Math.abs(o.top - at) < (o.h + th) / 2 + 2;
          })[0];
        };
        var at = top;
        var other = hit(at);
        for (var up = 0; other && up < 6; up++) {
          at = other.top - (other.h + th) / 2 - 3;
          other = hit(at);
        }
        if (other || at < th / 2 + 4) {
          at = top;
          other = hit(at);
          for (var down = 0; other && down < 6; down++) {
            at = other.top + (other.h + th) / 2 + 3;
            other = hit(at);
          }
        }
        x.el.style.left = left + "px";
        x.el.style.top = at + "px";
        placed.push({ left: left, top: at, w: tw, h: th });
      });
  }

  function layoutTable3d() {
    var box = document.getElementById("tableBox");
    if (!table3d.drawer || !box) return;
    var w = box.clientWidth;
    var h = box.clientHeight;
    if (!w || !h) return;
    var size = w + "x" + h;
    if (size !== table3d.size) {
      table3d.size = size;
      table3d.drawer.resize(w, h);
    }
    placeTable3dOverlay(box, table3d.drawer.anchors());
  }

  function stopTable3d() {
    if (table3d.motionQuery) table3d.motionQuery.removeEventListener("change", updateTable3d);
    table3d.motionQuery = null;
    if (table3d.observer) table3d.observer.disconnect();
    table3d.observer = null;
    if (table3d.drawer) table3d.drawer.dispose();
    if (table3d.canvas && table3d.canvas.parentNode) table3d.canvas.parentNode.removeChild(table3d.canvas);
    table3d.drawer = null;
    table3d.canvas = null;
    table3d.scene = null;
    table3d.size = "";
    var box = document.getElementById("tableBox");
    if (box) {
      Array.prototype.forEach.call(box.querySelectorAll(".t3d-caption"), function (el) {
        el.remove();
      });
      box.removeAttribute("data-phase");
      box.removeAttribute("data-motion");
    }
    var plaque = document.getElementById("plaque");
    if (plaque) plaque.style.top = "";
  }

  function table3dFail() {
    table3d.failed = true;
    stopTable3d();
    applyTableView(true);
  }

  function startTable3d(box) {
    var canvas = document.createElement("canvas");
    canvas.className = "table3d-canvas";
    canvas.setAttribute("aria-hidden", "true"); // alt i scenen står også som tekst på stolene og midten
    box.insertBefore(canvas, box.firstChild);
    table3d.canvas = canvas;
    if (window.matchMedia) {
      table3d.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      table3d.motionQuery.addEventListener("change", updateTable3d);
    }
    table3d.drawer = window.RundbordScene3d.create({ THREE: window.THREE, canvas: canvas, colorOf: table3dColor, onLost: function () { setTimeout(table3dFail, 0); } });
    if (typeof ResizeObserver !== "undefined") {
      table3d.observer = new ResizeObserver(function () {
        setTimeout(layoutTable3d, 0);
      });
      table3d.observer.observe(box);
      table3d.observer.observe(document.getElementById("plaque")); // ændrer midten størrelse, flyttes pilemærkerne
    }
  }

  // ---------------- Tastatur ----------------
  // Bordet tegnes tit under en kørsel. Fokus huskes som "hvad", ikke som element, så det kan sættes tilbage på det nye element.
  function table3dFocusKey() {
    var box = document.getElementById("tableBox");
    var a = document.activeElement;
    if (!box || !a || a === box || !box.contains(a)) return null;
    var seatEl = a.closest(".seat");
    var id = seatEl ? seatEl.getAttribute("data-seat-id") : null;
    if (id && a.classList.contains("coaster")) return '.seat[data-seat-id="' + id + '"] .coaster';
    if (id && a.classList.contains("icon-btn")) return '.seat[data-seat-id="' + id + '"] .icon-btn[data-group="' + a.getAttribute("data-group") + '"][data-key="' + a.getAttribute("data-key") + '"]';
    if (a.classList.contains("handoff-chip")) return '.handoff-chip[data-from="' + a.getAttribute("data-from") + '"][data-to="' + a.getAttribute("data-to") + '"]';
    if (a.classList.contains("seat-empty")) return ".seat-empty";
    if (a.classList.contains("t3d-goto")) return ".t3d-goto";
    if (a.classList.contains("t3d-read")) return ".t3d-read";
    return null;
  }

  function restoreTable3dFocus(key) {
    if (!key || (document.activeElement && document.activeElement !== document.body)) return; // fokus er flyttet med vilje, fx til et panel
    var box = document.getElementById("tableBox");
    var el = box.querySelector(key) || (key === ".t3d-goto" ? box.querySelector(".t3d-read") : null);
    if (el) el.focus({ preventScroll: true });
  }

  // Kaldes sidst i renderSeats(): start, opdatér eller luk 3D efter den valgte visning.
  function syncTable3d(mode) {
    if (mode !== "3d") {
      if (table3d.drawer) stopTable3d();
      return;
    }
    var box = document.getElementById("tableBox");
    try {
      if (!table3d.drawer) startTable3d(box);
      buildTable3dHandoffs(box);
      bindTable3dIcons(box);
      updateTable3d();
      // boblen står nederst i scenen og skal derfor også komme sidst for tastaturet
      var caption = box.querySelector(".t3d-caption");
      if (caption && caption !== box.lastElementChild) box.appendChild(caption);
      layoutTable3d();
    } catch (e) {
      console.error("3D-bordet kunne ikke tegnes", e);
      setTimeout(table3dFail, 0);
    }
  }
