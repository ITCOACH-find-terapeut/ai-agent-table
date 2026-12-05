// Sceneoversætteren til 3D-bordet: bordets tilstand ind, en beskrivelse af scenen ud. Ren logik uden DOM, grafik og tekster.
// Den træffer ingen nye beslutninger om kørslen: stolenes tilstand kommer fra lib/viewstate.js, og intet vises, som appen ikke kan dokumentere.
// sceneView() beskriver, hvordan bordet ser ud lige nu. cuesFor() oversætter én hændelse til korte engangsbevægelser.
// Tegneren (ikke skrevet endnu) omsætter vinkler, klipnavne, blik og øjenlys til geometri og animation.
// window.RundbordSceneView i appen, require() i node-tests.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./viewstate.js"), require("./roles.js"));
  else root.RundbordSceneView = factory(root.RundbordViewState, root.RundbordRoles);
})(typeof window !== "undefined" ? window : this, function (ViewState, Roles) {
  // Flere stole end dette vises i 2D: ved 8 overlappede navneskiltene i prototypen.
  var MAX_SEATS = 6;

  // Robottens udtryk (kendetegn) ud fra stolens begreb. En kontrolstol er altid "kontrol", uanset begreb. Ukendte begreber er "neutral".
  var FIGURES = {
    Orchestrator: "koordinator", Router: "koordinator", "PM (Product)": "koordinator",
    Builder: "bygger", Database: "bygger", Frontend: "bygger", Backend: "bygger", DevOps: "bygger",
    Researcher: "forsker", Clarifier: "forsker", Architect: "forsker", Planner: "forsker",
    "OUT Writer": "skribent", Documenter: "skribent", Communicator: "skribent",
    Reviewer: "kritiker", Evaluator: "kritiker",
    Tester: "tester",
    Security: "vagt", Compliance: "vagt",
  };

  // Kald med disse formål er stolens eget arbejde ved bordet. Prøvekald, varianter, Tredje øje m.m. bevæger ingen robot.
  var SEAT_PURPOSES = { run: true, chat: true };

  function figureOf(seat) {
    if (seat && seat.checks) return "kontrol";
    var concept = Roles.conceptOf(seat);
    return Object.prototype.hasOwnProperty.call(FIGURES, concept) ? FIGURES[concept] : "neutral";
  }

  // Stolene sidder i en bue bag bordet; 0 grader er bagerst i midten, positive vinkler mod højre set fra kameraet.
  function arcAngles(n) {
    var half = Math.min(60 + 7.5 * n, 110);
    var out = [];
    for (var i = 0; i < n; i++) out.push(n === 1 ? 0 : -half + (i * 2 * half) / (n - 1));
    return out;
  }

  // Ligger bolden hos brugeren? Kontrol og mandatets pause kendes fra kørslens tilstand; kuverten og andre ventepunkter gives som run.awaiting.
  function ballOf(view, run) {
    if (view.pendingCheckId) return { kind: view.pendingKind === "pause" ? "pause" : "check", seatId: view.pendingCheckId };
    if (run.awaiting && run.awaiting.kind) return { kind: run.awaiting.kind, seatId: run.awaiting.seatId || null };
    if (view.routePendingId) return { kind: "route", seatId: view.routePendingId };
    return null;
  }

  function gaze(kind, seatId) {
    return { kind: kind, seatId: seatId || null };
  }

  // Blik uden særlig grund: mod den, der taler, ellers mod midten.
  function ambient(speakerId, selfId) {
    return speakerId && speakerId !== selfId ? gaze("seat", speakerId) : gaze("centre");
  }

  // Positur, blik og øjenlys for én stol. Klipnavnene er dem i bestillingen og i prototypens modtagetest.
  function lookOf(s, ctx) {
    var rest = { clip: "hvile", gaze: ambient(ctx.speakerId, s.id), eye: "calm" };
    if (ctx.phase === "stopped") return { clip: "sluk", gaze: gaze("down"), eye: "off" };
    if (ctx.ball && ctx.ball.seatId === s.id) return { clip: "haand_op", gaze: gaze("user"), eye: "wait" };
    // "Tænker" vises kun, mens et kald til stolen faktisk er i gang. Kørslens status "arbejder" er ikke nok: den dækker også ventetid.
    if (s.calling && !ctx.ball) return { clip: s.figure === "skribent" ? "skriv" : "taenker", gaze: gaze("centre"), eye: "working" };
    switch (s.state) {
      case "handing":
        return { clip: "raek_over", gaze: ctx.handoff && ctx.handoff.toId ? gaze("seat", ctx.handoff.toId) : gaze("centre"), eye: "calm" };
      case "receiving":
        return { clip: "modtag", gaze: ctx.handoff && ctx.handoff.fromId ? gaze("seat", ctx.handoff.fromId) : gaze("centre"), eye: "calm" };
      case "failed":
        return { clip: "sunket", gaze: gaze("down"), eye: "fail" };
      case "check-failed":
      case "pause-ask":
      case "choosing":
      case "need":
        return { clip: "haand_op", gaze: gaze("user"), eye: "wait" };
      case "done":
        return ctx.phase === "finished" ? { clip: "laen_tilbage", gaze: gaze("user"), eye: "calm" } : rest;
      default:
        return rest;
    }
  }

  var LOOPS = { hvile: true, taenker: true, skriv: true };

  // input:
  //   seats       bordets stole ([{ id, name, color, role, checks }]) i den rækkefølge, de sidder
  //   view        samme kontekst som seatView() får i 2D-bordet (order, runActive, runIndex, pendingCheckId, handoff, …)
  //   run         { callingSeatIds: stole med et kald i gang lige nu, awaiting: null | { kind, seatId } (fx kuverten), stopped: kørslen er stoppet }
  //   board       { projectName, githubUrl, seatCount }   centreCtx  som centreView() får
  //   io          { in: [], out: [] }                     readerCount  stole, der læser IN
  // Returnerer { supported, reason, ... }. Kan 3D ikke vise bordet, er supported false, og appen bruger 2D.
  function sceneView(input) {
    input = input || {};
    var seats = input.seats || [];
    if (!seats.length) return { supported: false, reason: "no-seats" };
    if (seats.length > MAX_SEATS) return { supported: false, reason: "too-many-seats" };

    var view = input.view || {};
    var run = input.run || {};
    var onBoard = {};
    seats.forEach(function (s) {
      onBoard[s.id] = true;
    });
    var calling = (run.callingSeatIds || []).filter(function (id) {
      return onBoard[id];
    });
    var ball = ballOf(view, run);
    var stopped = Boolean(run.stopped) && !view.runActive;
    var phase = stopped ? "stopped" : ball ? "awaiting" : view.runActive ? "running" : view.runFinished ? "finished" : "idle";
    var speakerId = calling[0] || (phase === "running" && view.currentId && onBoard[view.currentId] ? view.currentId : null);
    // Scenen bevæger sig kun, mens noget faktisk sker. Venter den på brugeren, er den stoppet eller færdig, eller sker der intet, står den stille.
    var live = !ball && !stopped && (phase === "running" || calling.length > 0);
    var ctx = { phase: phase, ball: ball, speakerId: speakerId, handoff: view.handoff || null };
    var angles = arcAngles(seats.length);

    var out = seats.map(function (seat, i) {
      var sv = ViewState.seatView(seat, view);
      var s = {
        id: seat.id,
        name: seat.name,
        color: seat.color || null,
        figure: figureOf(seat),
        index: i,
        angle: angles[i],
        state: stopped ? "stopped" : sv.key,
        activity: stopped ? { kind: "none" } : sv.activity,
        turn: !stopped && sv.turn,
        decide: !stopped && sv.decide,
        needsYou: sv.needsYou,
        calling: !stopped && calling.indexOf(seat.id) >= 0,
      };
      var look = lookOf(s, ctx);
      s.pose = { clip: look.clip, loop: live && Boolean(LOOPS[look.clip]) };
      s.gaze = look.gaze;
      s.eye = look.eye;
      return s;
    });

    var centre = ViewState.centreView(input.board || { seatCount: seats.length }, input.centreCtx || {});
    return {
      supported: true,
      reason: null,
      phase: phase,
      ball: ball,
      motion: live ? "live" : "still",
      speakerId: speakerId,
      seats: out,
      centre: centre,
      shield: centre.shield,
      io: ViewState.ioView(input.io, input.readerCount),
    };
  }

  function cue(seatId, clip, look, eye) {
    return { seatId: seatId, clip: clip, gaze: look, eye: eye, token: null };
  }

  // event: { type, seatId, data } som i bordets hændelsesliste. scene: resultatet af sceneView().
  // Returnerer engangsbevægelser (hver højst 1,5 s i tegneren). Ukendte hændelser og stole uden for scenen giver ingenting.
  function cuesFor(event, scene) {
    if (!event || !scene || !scene.supported || scene.phase === "stopped") return [];
    var has = {};
    scene.seats.forEach(function (s) {
      has[s.id] = true;
    });
    var id = event.seatId;
    if (!id || !has[id]) return [];
    var data = event.data || {};
    switch (event.type) {
      case "call.completed":
        return SEAT_PURPOSES[data.purpose] ? [cue(id, "nik", ambient(scene.speakerId, id), "calm")] : [];
      case "call.failed":
        return SEAT_PURPOSES[data.purpose] ? [cue(id, "sunket", gaze("down"), "fail")] : [];
      case "call.retried":
        return [cue(id, "ryst_hoved", gaze("centre"), "warn")];
      case "handoff.built": {
        // Hændelsens stol er modtageren; afsenderen står i data.fromSeatId og kan mangle (så er der ingen at række ud fra).
        var from = data.fromSeatId && data.fromSeatId !== id && has[data.fromSeatId] ? data.fromSeatId : null;
        var receive = cue(id, "modtag", from ? gaze("seat", from) : gaze("centre"), "flash");
        if (!from) return [receive];
        var give = cue(from, "raek_over", gaze("seat", id), "flash");
        give.token = { fromId: from, toId: id };
        return [give, receive];
      }
      case "check.passed":
        return [cue(id, "nik", gaze("centre"), "pass")];
      case "check.failed":
        return [cue(id, "ryst_hoved", gaze("centre"), "fail")];
      case "check.unclear":
      case "check.unproven":
        return [cue(id, "skuldertraek", gaze("centre"), "warn")];
      case "check.overridden":
        return [cue(id, "laen_tilbage", gaze("user"), "calm")];
      case "memory.injected":
        return [cue(id, "peg_paa_midten", gaze("centre"), "flash")];
      default:
        return [];
    }
  }

  // ---------------- Taleboblen ----------------
  var LINE_MAX = 110; // tegn; boblen viser højst to linjer

  // Det svar, taleboblen viser: under en kørsel kørslens eget seneste (ellers ingen), uden kørsel det nyeste svar i den seneste opgave.
  // Intet opfindes: findes svaret ikke, eller er stolen væk, er der ingen boble.
  //   o: { messages, runActive, runReplyId, since (tidspunkt for den seneste opgave), seatIds }
  function captionMessage(o) {
    var onBoard = o.seatIds || [];
    var list = (o.messages || []).filter(function (m) {
      return m.role === "assistant" && !(m.meta && m.meta.talk) && onBoard.indexOf(m.seatId) >= 0;
    });
    if (o.runActive) {
      return list.filter(function (m) { return m.id === o.runReplyId; })[0] || null;
    }
    if (o.since) list = list.filter(function (m) { return m.at >= o.since; });
    return list[list.length - 1] || null;
  }

  // Svarets første linje med indhold, uden formateringstegn, kortet af ved et mellemrum.
  function replyLine(text, max) {
    max = max || LINE_MAX;
    var lines = String(text || "").split(/\r?\n/);
    var line = "";
    for (var i = 0; i < lines.length && !line; i++) {
      line = lines[i].replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+)/, "").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
      if (/^[-=_*]{3,}$/.test(line)) line = "";
    }
    if (line.length <= max) return line;
    var cut = line.slice(0, max - 1);
    var space = cut.lastIndexOf(" ");
    return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "") + "…";
  }

  // ---------------- Pilemærkerne mellem stolene ----------------
  function overlaps(a, b, gap) {
    return Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + gap;
  }

  // Hvert mærke lægges på vejen fra afsender til modtager, nærmest modtageren, hvor det hverken dækker et skilt, midten, boblen eller et andet mærke.
  //   edges [{from,to}], plates { stolId: {x,y} } (hvor stolens plads ved bordet ses på skærmen), centre {x,y},
  //   obstacles [{x,y,w,h}] (midtpunkt og mål), box {w,h}, size mærkets bredde. Returnerer [{x,y,angle,free}] i samme rækkefølge; null uden pladser.
  function placeChips(edges, plates, centre, obstacles, box, size) {
    size = size || 24;
    var taken = [];
    var STEPS = [0.66, 0.56, 0.76, 0.46, 0.36, 0.86];
    var SHIFTS = [0]; // op og ned i små trin: ved mange stole er det ledige bånd mellem skilte og midte kun få punkter højt
    for (var d = 2; d <= 56; d += 2) SHIFTS.push(-d, d);
    return (edges || []).map(function (e) {
      var a = plates[e.from];
      var b = plates[e.to];
      if (!a || !b) return null;
      var q = { x: centre.x + ((a.x + b.x) / 2 - centre.x) * 0.85, y: centre.y + ((a.y + b.y) / 2 - centre.y) * 0.85 };
      function at(s) {
        return {
          x: (1 - s) * (1 - s) * a.x + 2 * (1 - s) * s * q.x + s * s * b.x,
          y: (1 - s) * (1 - s) * a.y + 2 * (1 - s) * s * q.y + s * s * b.y,
          angle: Math.round((Math.atan2(2 * (1 - s) * (q.y - a.y) + 2 * s * (b.y - q.y), 2 * (1 - s) * (q.x - a.x) + 2 * s * (b.x - q.x)) * 180) / Math.PI),
        };
      }
      var found = null;
      var GAPS = [2, 0]; // helst lidt luft; ellers må mærket røre en kant, men aldrig dække noget
      for (var g = 0; g < GAPS.length && !found; g++)
      for (var i = 0; i < SHIFTS.length && !found; i++) {
        for (var j = 0; j < STEPS.length && !found; j++) {
          var p = at(STEPS[j]);
          var r = { x: p.x, y: p.y + SHIFTS[i], w: size, h: size };
          var inside = r.x >= size / 2 + 2 && r.x <= box.w - size / 2 - 2 && r.y >= size / 2 + 2 && r.y <= box.h - size / 2 - 2;
          if (inside && !(obstacles || []).concat(taken).some(function (o) { return overlaps(r, o, GAPS[g]); })) found = { x: r.x, y: r.y, angle: p.angle, free: true };
        }
      }
      if (!found) {
        var f = at(STEPS[0]);
        found = { x: Math.max(size / 2 + 2, Math.min(box.w - size / 2 - 2, f.x)), y: Math.max(size / 2 + 2, Math.min(box.h - size / 2 - 2, f.y)), angle: f.angle, free: false };
      }
      taken.push({ x: found.x, y: found.y, w: size, h: size });
      return found;
    });
  }

  return { MAX_SEATS: MAX_SEATS, arcAngles: arcAngles, figureOf: figureOf, sceneView: sceneView, cuesFor: cuesFor, captionMessage: captionMessage, replyLine: replyLine, placeChips: placeChips };
});
