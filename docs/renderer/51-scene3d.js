// 51-scene3d.js
// Tegneren til 3D-bordet (prøve): rum i messing og drivhus, stiliserede robotter bygget i kode, blik, øjenlys og bevægelser.
// Den ved intet om kørslen. Den får en scenebeskrivelse (lib/sceneview.js) og engangsbevægelser og tegner dem. Al tekst og alle knapper er HTML oven på (renderer/52-table3d.js).
// Den tegner kun, mens noget bevæger sig, højst ca. 30 billeder i sekundet. Står scenen stille, stopper tegneløkken helt.
// Three.js (vendor/three/, MIT) hentes først, når 3D vælges, og gives ind til create().

(function () {
  var PI = Math.PI;
  var TABLE_Y = 1.3;
  var TABLE_R = 3.3;
  var SEAT_R = 4.0;
  var PLATE_R = 2.35;
  var HEAD_TOP_Y = 3.45; // lige over hat, hjelm og antenner
  var BASE_HALF_TAN = Math.tan((20.5 * PI) / 180) * 1.32 * 0.94; // vandret udsnit ved billedforholdet 1,32; smallere billeder får større lodret synsvinkel
  var EYE = { calm: 0x4fd1c0, working: 0x4fd1c0, wait: 0xffc247, fail: 0xff5a4f, pass: 0x62e07f, warn: 0xffc247, flash: 0xeafffb, off: 0x000000 };

  // Hver figur har sit eget ansigt og kendetegn, så rollerne kan skelnes uden tekst. Navnet står altid også som HTML.
  var FIGURES = {
    koordinator: { face: "lens", top: "hat" },
    bygger: { face: "visor", top: "helmet" },
    forsker: { face: "lens", top: "loupe" },
    skribent: { face: "screen", top: "antennae" },
    kritiker: { face: "lamps", top: "brow" },
    tester: { face: "visor", top: "dial" },
    vagt: { face: "screen", top: "badge" },
    kontrol: { face: "lamps", top: "pipe" },
    neutral: { face: "visor", top: "knob" },
  };

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }
  function smooth(x) {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  }

  // Positurerne. abs sætter et leds drejning, add lægger oven i, pos flytter. t er sekunder siden klippet startede.
  var CLIPS = {
    hvile: { pose: function () { return {}; } },
    taenker: {
      pose: function (t) {
        var tap = Math.sin(t * 10) * 0.04;
        return { abs: { uaR: [-1.0, 0.25, 0.1], faR: [-2.45 + tap, 0, 0] }, add: { head: [0.14, 0, 0] } };
      },
    },
    skriv: {
      pose: function (t) {
        var w = Math.sin(t * 9) * 0.12;
        return { abs: { uaR: [-1.2, 0, 0.06], faR: [-0.3 + w, 0, 0], uaL: [-1.2, 0, -0.06], faL: [-0.3 - w, 0, 0] }, add: { head: [0.2, 0, 0] } };
      },
    },
    raek_over: {
      dur: 1.25,
      aim: 0.15,
      pose: function (t, yaw) {
        return { abs: { shR: [0, yaw, 0], uaR: [-1.38, 0, 0], faR: [-0.12, 0, 0] }, add: { spine: [0, yaw * 0.15, 0] } };
      },
    },
    modtag: { dur: 1.0, pose: function () { return { abs: { uaR: [-1.1, 0, 0.1], faR: [-1.75, 0, 0] }, add: { head: [0.1, 0, 0] } }; } },
    peg_paa_midten: {
      dur: 0.9,
      aim: 0,
      pose: function (t, yaw) {
        return { abs: { shR: [0, yaw, 0], uaR: [-1.5, 0, 0], faR: [-0.05, 0, 0] } };
      },
    },
    nik: { dur: 0.65, pose: function (t) { return { add: { head: [0.34 * Math.sin((PI * Math.min(t, 0.65)) / 0.65), 0, 0] } }; } },
    ryst_hoved: { dur: 0.9, pose: function (t) { return { add: { head: [0, 0.42 * Math.sin(t * 15) * Math.max(0, 1 - t / 0.9), 0] } }; } },
    skuldertraek: {
      dur: 1.1,
      pose: function () {
        return {
          abs: { uaL: [-1.0, 0, -0.5], faL: [-0.9, 0, 0], uaR: [-1.0, 0, 0.5], faR: [-0.9, 0, 0] },
          add: { head: [0, 0, 0.16], spine: [-0.05, 0, 0] },
          pos: { shL: [0, 0.12, 0], shR: [0, 0.12, 0] },
        };
      },
    },
    sunket: {
      dur: 1.2,
      settle: 0.5,
      pose: function () {
        return {
          abs: { uaL: [-1.0, 0, -0.06], faL: [-0.1, 0, 0], uaR: [-1.0, 0, 0.06], faR: [-0.1, 0, 0] },
          add: { spine: [0.36, 0, 0], head: [0.42, 0, 0] },
          pos: { shL: [0, -0.08, 0], shR: [0, -0.08, 0] },
        };
      },
    },
    haand_op: {
      dur: 1.5,
      settle: 1.7,
      pose: function (t) {
        var w = Math.sin(t * 14) * 0.38 * Math.max(0, 1 - t / 1.6);
        return { abs: { uaR: [-2.85, 0, 0.62], faR: [-0.35, 0, w] }, add: { spine: [-0.04, 0, 0] } };
      },
    },
    laen_tilbage: {
      dur: 1.3,
      settle: 0.5,
      pose: function () {
        return { abs: { uaL: [-0.9, 0, -0.25], faL: [-2.1, 0, 0], uaR: [-0.9, 0, 0.25], faR: [-2.1, 0, 0] }, add: { spine: [-0.2, 0, 0], head: [-0.05, 0, 0] } };
      },
    },
    sluk: { dur: 0.6, settle: 0.5, pose: function () { return { add: { spine: [0.16, 0, 0], head: [0.52, 0, 0] } }; } },
  };
  var LOOPING = { hvile: true, taenker: true, skriv: true };

  // opts: { THREE, canvas, colorOf(nøgle) → CSS-farve, onLost() }
  function create(opts) {
    var T = opts.THREE;
    var canvas = opts.canvas;
    var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: "low-power" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    var scene = new T.Scene();
    scene.background = new T.Color(0x07100f);
    scene.fog = new T.Fog(0x07100f, 22, 40);
    var camera = new T.PerspectiveCamera(41, 4 / 3, 0.1, 100);
    var size = { w: 640, h: 480 };
    var geos = new Set();
    var mats = [];
    var texs = [];

    function keep(g) {
      geos.add(g);
      return g;
    }
    function mat(color, metal, rough, extra) {
      var m = new T.MeshStandardMaterial(Object.assign({ color: color, metalness: metal, roughness: rough }, extra || {}));
      mats.push(m);
      return m;
    }
    var MAT = {
      brass: mat(0xb8893f, 0.82, 0.36),
      brassDark: mat(0x7d5c2c, 0.85, 0.5),
      iron: mat(0x2a2f31, 0.7, 0.45),
      leather: mat(0x2c1a12, 0.1, 0.7),
      wood: mat(0x4e2c17, 0.05, 0.42),
      plaque: mat(0x16201d, 0.2, 0.8),
      floor: mat(0x0f1817, 0.35, 0.6),
      leafA: mat(0x3f7a3a, 0, 0.75),
      leafB: mat(0x2c5c34, 0, 0.8),
      leafC: mat(0x5b8f45, 0, 0.7),
      clay: mat(0x8a4f2c, 0.05, 0.8),
      helmet: mat(0xd39a2e, 0.35, 0.5),
      paper: mat(0xeee6d2, 0, 0.85),
      glass: mat(0x9fe8dc, 0.1, 0.15, { transparent: true, opacity: 0.35 }),
    };

    // Afrundet kasse: det, der gør robotterne til andet end klodser. Geometrien genbruges, når målene er ens.
    var rboxCache = {};
    function rbox(w, h, d, r) {
      var key = [w, h, d, r].join(",");
      if (rboxCache[key]) return rboxCache[key];
      var x = -w / 2;
      var y = -h / 2;
      var s = new T.Shape();
      s.moveTo(x + r, y);
      s.lineTo(x + w - r, y);
      s.quadraticCurveTo(x + w, y, x + w, y + r);
      s.lineTo(x + w, y + h - r);
      s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      s.lineTo(x + r, y + h);
      s.quadraticCurveTo(x, y + h, x, y + h - r);
      s.lineTo(x, y + r);
      s.quadraticCurveTo(x, y, x + r, y);
      var bevel = Math.min(r * 0.8, d * 0.35);
      var g = new T.ExtrudeGeometry(s, { depth: d - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 6 });
      g.center();
      g.userData.shared = true;
      rboxCache[key] = keep(g);
      return g;
    }
    function mesh(parent, geo, material, x, y, z, shadow) {
      var m = new T.Mesh(geo, material);
      m.position.set(x || 0, y || 0, z || 0);
      if (shadow !== false) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
      parent.add(m);
      return m;
    }
    function group(parent, x, y, z) {
      var g = new T.Group();
      g.position.set(x || 0, y || 0, z || 0);
      parent.add(g);
      return g;
    }
    function cylGeo(a, b, h, n) {
      return new T.CylinderGeometry(a, b, h, n || 18);
    }

    // ---------------- Rummet: et drivhus af glas og messing, en lampe, bordet og bakkerne ----------------
    var seed = 7;
    function rnd() {
      seed = (seed * 16807) % 2147483647; // fast frø: rummet ser ens ud hver gang
      return (seed - 1) / 2147483646;
    }

    function windowTexture() {
      var c = document.createElement("canvas");
      c.width = 2048;
      c.height = 512;
      var g = c.getContext("2d");
      var sky = g.createLinearGradient(0, 0, 0, 512);
      sky.addColorStop(0, "#123a40");
      sky.addColorStop(0.55, "#17504a");
      sky.addColorStop(1, "#0a1a17");
      g.fillStyle = sky;
      g.fillRect(0, 0, 2048, 512);
      for (var k = 0; k < 520; k++) {
        g.fillStyle = "rgba(" + ((24 + rnd() * 40) | 0) + "," + ((80 + rnd() * 90) | 0) + "," + ((40 + rnd() * 40) | 0) + ",0.34)";
        g.beginPath();
        g.ellipse(rnd() * 2048, 190 + rnd() * 322, 6 + rnd() * 30, 4 + rnd() * 14, rnd() * PI, 0, PI * 2);
        g.fill();
      }
      for (var j = 0; j < 18; j++) {
        g.fillStyle = "rgba(255,186,96,.85)";
        g.beginPath();
        g.arc(rnd() * 2048, 410 + rnd() * 80, 2.5 + rnd() * 3, 0, PI * 2);
        g.fill();
      }
      // drivhusets fag: lodrette sprosser og runde buer foroven, i mørk messing
      g.strokeStyle = "#6d5328";
      for (var i = 0; i < 16; i++) {
        var x = i * 128;
        g.lineWidth = 8;
        g.beginPath();
        g.moveTo(x + 4, 512);
        g.lineTo(x + 4, 110);
        g.arc(x + 64, 110, 60, PI, 0);
        g.lineTo(x + 124, 512);
        g.stroke();
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(x + 64, 50);
        g.lineTo(x + 64, 512);
        for (var y = 170; y < 500; y += 86) {
          g.moveTo(x + 4, y);
          g.lineTo(x + 124, y);
        }
        g.stroke();
      }
      var t = new T.CanvasTexture(c);
      t.colorSpace = T.SRGBColorSpace;
      texs.push(t);
      return t;
    }

    var wallMat = new T.MeshBasicMaterial({ map: windowTexture(), side: T.BackSide, color: 0xc2ccc8, fog: false });
    mats.push(wallMat);
    mesh(scene, keep(new T.CylinderGeometry(15, 15, 9, 48, 1, true)), wallMat, 0, 4.5, 0, false);
    var floor = mesh(scene, keep(new T.CircleGeometry(15, 48)), MAT.floor, 0, 0, 0, false);
    floor.rotation.x = -PI / 2;
    floor.receiveShadow = true;
    [8.4, 7.6].forEach(function (r) {
      var ring = mesh(scene, keep(new T.TorusGeometry(r, 0.035, 6, 96)), MAT.brassDark, 0, 0.02, 0, false);
      ring.rotation.x = PI / 2;
    });

    // Planter i krukker langs væggen. Bladene er flade kugler samlet i få instanser, så de næsten ikke koster tegnekald.
    (function plants() {
      var leafGeo = keep(new T.SphereGeometry(1, 8, 6));
      var potGeo = keep(cylGeo(0.62, 0.44, 0.8, 14));
      var leaves = [[], [], []];
      for (var p = 0; p < 13; p++) {
        var a = -2.5 + (p / 12) * 5.0 + (rnd() - 0.5) * 0.15; // 0 er bagerst i midten
        var r = 8.4 + rnd() * 1.8;
        var px = Math.sin(a) * r;
        var pz = -Math.cos(a) * r;
        mesh(scene, potGeo, MAT.clay, px, 0.4, pz, false);
        var tall = 1.4 + rnd() * 2.2;
        for (var q = 0; q < 34; q++) {
          var d = new T.Object3D();
          var hh = rnd();
          var spread = 0.25 + (1 - hh) * 0.85;
          d.position.set(px + (rnd() - 0.5) * spread * 2, 0.8 + hh * tall, pz + (rnd() - 0.5) * spread);
          d.rotation.set((rnd() - 0.5) * 1.4, rnd() * PI, (rnd() - 0.5) * 1.4);
          d.scale.set(0.34 + rnd() * 0.22, 0.05, 0.15 + rnd() * 0.1);
          d.updateMatrix();
          leaves[(rnd() * 3) | 0].push(d.matrix.clone());
        }
      }
      [MAT.leafA, MAT.leafB, MAT.leafC].forEach(function (m, i) {
        var inst = new T.InstancedMesh(leafGeo, m, leaves[i].length);
        leaves[i].forEach(function (mx, k) {
          inst.setMatrixAt(k, mx);
        });
        scene.add(inst);
      });
    })();

    var lamp = group(scene, 0, 6.9, -0.6);
    var shadeMat = mat(0xb8893f, 0.85, 0.35, { side: T.DoubleSide });
    mesh(lamp, keep(new T.CylinderGeometry(0.45, 1.6, 0.6, 32, 1, true)), shadeMat, 0, 0, 0, false);
    mesh(lamp, keep(cylGeo(0.035, 0.035, 3, 8)), MAT.brassDark, 0, 1.8, 0, false);
    var glowMat = new T.MeshBasicMaterial({ color: 0xffc888 });
    mats.push(glowMat);
    var glow = mesh(lamp, keep(new T.CircleGeometry(1.35, 32)), glowMat, 0, -0.29, 0, false);
    glow.rotation.x = PI / 2;

    scene.add(new T.HemisphereLight(0x8fcfd0, 0x2a1c0e, 1.25));
    var spot = new T.SpotLight(0xffbd78, 300, 0, 1.15, 0.9, 2);
    spot.position.set(0, 8.0, 0.3);
    spot.target.position.set(0, TABLE_Y, 0.3);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0004;
    spot.shadow.radius = 4;
    scene.add(spot, spot.target);
    var rim = new T.DirectionalLight(0x58b6bc, 1.0);
    rim.position.set(-6, 6, -8);
    scene.add(rim);
    var fill = new T.DirectionalLight(0xffdcb4, 1.0);
    fill.position.set(3, 7, 12);
    scene.add(fill);

    mesh(scene, keep(cylGeo(TABLE_R, TABLE_R, 0.28, 72)), MAT.wood, 0, TABLE_Y - 0.14, 0);
    mesh(scene, keep(cylGeo(1.9, 2.3, TABLE_Y - 0.28, 32)), MAT.wood, 0, (TABLE_Y - 0.28) / 2, 0);
    [[TABLE_R, 0.075, -0.02], [2.9, 0.022, 0.008], [1.55, 0.018, 0.008]].forEach(function (r) {
      var ring = mesh(scene, keep(new T.TorusGeometry(r[0], r[1], 8, 96)), MAT.brass, 0, TABLE_Y + r[2], 0, false);
      ring.rotation.x = PI / 2;
    });
    mesh(scene, keep(cylGeo(1.3, 1.3, 0.05, 48)), MAT.plaque, 0, TABLE_Y + 0.025, 0);

    function tray(x, z) {
      var g = group(scene, x, TABLE_Y, z);
      mesh(g, rbox(1.25, 0.06, 0.8, 0.02), MAT.brassDark, 0, 0.03, 0);
      [-0.4, 0.4].forEach(function (zz) {
        mesh(g, rbox(1.25, 0.14, 0.05, 0.02), MAT.brass, 0, 0.09, zz);
      });
      [-0.62, 0.62].forEach(function (xx) {
        mesh(g, rbox(0.05, 0.14, 0.8, 0.02), MAT.brass, xx, 0.09, 0);
      });
      // op til tre ark viser, at der ligger noget i mappen (det præcise antal står i IN/OUT-båndet under bordet)
      var sheets = [0, 1, 2].map(function (i) {
        var s = mesh(g, keep(new T.BoxGeometry(0.85, 0.015, 0.58)), MAT.paper, (i - 1) * 0.05, 0.075 + i * 0.022, (i - 1) * 0.02);
        s.rotation.y = (i - 1) * 0.12;
        s.visible = false;
        return s;
      });
      return { group: g, sheets: sheets };
    }
    var trayIn = tray(-1.95, 1.75);
    var trayOut = tray(1.95, 1.75);

    // ---------------- Robotterne ----------------
    function eyeMaterial() {
      var m = new T.MeshStandardMaterial({ color: 0x0c1010, emissive: EYE.calm, emissiveIntensity: 1.2, roughness: 0.35 });
      return m;
    }

    function buildRobot(figureName, seatColor) {
      var fig = FIGURES[figureName] || FIGURES.neutral;
      var own = []; // materialer, der kun hører til denne robot
      var eyeMat = eyeMaterial();
      own.push(eyeMat);
      var bandMat = new T.MeshStandardMaterial({ color: new T.Color(seatColor), metalness: 0.25, roughness: 0.5 });
      own.push(bandMat);
      var root = new T.Group();
      var sw = group(root);
      var bones = { sw: sw };
      var eyes = []; // dele, der flytter sig med blikket

      var sph = keep(new T.SphereGeometry(1, 20, 14));
      function ball(parent, r, m, x, y, z) {
        var b = mesh(parent, sph, m, x, y, z);
        b.scale.setScalar(r);
        return b;
      }
      function ring(parent, r, tube, m, x, y, z) {
        return mesh(parent, keep(new T.TorusGeometry(r, tube, 10, 28)), m, x, y, z, false);
      }

      var chair = group(sw);
      mesh(chair, rbox(1.45, 0.18, 1.3, 0.08), MAT.leather, 0, 0.7, -0.12);
      mesh(chair, rbox(1.4, 1.85, 0.2, 0.3), MAT.leather, 0, 1.58, -0.85);
      var crest = ring(chair, 0.62, 0.035, MAT.brassDark, 0, 1.92, -0.76);
      crest.scale.y = 0.75;
      [-0.78, 0.78].forEach(function (x) {
        mesh(chair, rbox(0.16, 0.14, 1.1, 0.06), MAT.brassDark, x, 1.12, -0.15);
      });
      mesh(chair, keep(cylGeo(0.12, 0.16, 0.65)), MAT.iron, 0, 0.35, -0.12);

      var pelvis = group(sw, 0, 0.8, 0);
      mesh(pelvis, rbox(0.82, 0.3, 0.6, 0.12), MAT.iron, 0, 0, 0);
      var spine = group(pelvis, 0, 0.15, 0);
      var chest = group(spine, 0, 0.3, 0);
      var torso = mesh(chest, keep(new T.LatheGeometry([[0.0, -0.22], [0.36, -0.2], [0.44, 0.0], [0.56, 0.4], [0.52, 0.62], [0.3, 0.74], [0.0, 0.76]].map(function (p) { return new T.Vector2(p[0], p[1]); }), 28)), MAT.brass, 0, 0, 0);
      torso.scale.z = 0.68;
      var belly = ring(chest, 0.43, 0.025, MAT.brassDark, 0, 0.0, 0);
      belly.rotation.x = PI / 2;
      belly.scale.y = 0.68;
      var port = ring(chest, 0.14, 0.03, MAT.brassDark, 0, 0.3, 0.375);
      port.rotation.x = -0.08;
      var heart = mesh(chest, keep(new T.CircleGeometry(0.1, 24)), eyeMat, 0, 0.3, 0.374, false);
      heart.rotation.x = -0.08;
      // kraven i stolens farve binder robotten til navneskiltet
      var collar = ring(chest, 0.27, 0.075, bandMat, 0, 0.72, 0);
      collar.rotation.x = PI / 2;
      collar.scale.y = 0.8;

      var neck = group(chest, 0, 0.78, 0);
      mesh(neck, keep(cylGeo(0.12, 0.15, 0.2)), MAT.iron, 0, 0.05, 0);
      var head = group(neck, 0, 0.1, 0);
      mesh(head, rbox(0.84, 0.66, 0.68, 0.24), MAT.brass, 0, 0.33, 0);
      [-0.45, 0.45].forEach(function (x) {
        var ear = mesh(head, keep(cylGeo(0.13, 0.13, 0.09, 20)), MAT.brassDark, x, 0.32, 0);
        ear.rotation.z = PI / 2;
      });

      if (fig.face === "lens") {
        mesh(head, rbox(0.62, 0.42, 0.08, 0.18), MAT.iron, 0, 0.34, 0.33);
        ring(head, 0.17, 0.035, MAT.brass, 0, 0.34, 0.382);
        eyes.push({ m: mesh(head, keep(new T.CircleGeometry(0.11, 24)), eyeMat, 0, 0.34, 0.386, false), bx: 0, by: 0.34, rx: 0.09, ry: 0.05 });
      } else if (fig.face === "lamps") {
        var pupil = new T.MeshBasicMaterial({ color: 0x06100f });
        own.push(pupil);
        [-0.2, 0.2].forEach(function (x) {
          ring(head, 0.15, 0.035, MAT.brassDark, x, 0.35, 0.355);
          var lampEye = ball(head, 0.13, eyeMat, x, 0.35, 0.31);
          lampEye.castShadow = false;
          eyes.push({ m: mesh(head, keep(new T.CircleGeometry(0.05, 16)), pupil, x, 0.35, 0.445, false), bx: x, by: 0.35, rx: 0.055, ry: 0.04 });
        });
      } else if (fig.face === "visor") {
        mesh(head, rbox(0.72, 0.22, 0.08, 0.1), MAT.iron, 0, 0.36, 0.33);
        eyes.push({ m: mesh(head, rbox(0.2, 0.075, 0.03, 0.03), eyeMat, 0, 0.36, 0.385, false), bx: 0, by: 0.36, rx: 0.22, ry: 0.035 });
      } else {
        mesh(head, rbox(0.66, 0.46, 0.08, 0.12), MAT.iron, 0, 0.32, 0.33);
        [-0.13, 0.13].forEach(function (x) {
          eyes.push({ m: mesh(head, rbox(0.08, 0.2, 0.03, 0.035), eyeMat, x, 0.32, 0.385, false), bx: x, by: 0.32, rx: 0.08, ry: 0.05 });
        });
      }

      if (fig.top === "hat") {
        mesh(head, keep(cylGeo(0.56, 0.56, 0.05, 28)), MAT.brassDark, 0, 0.69, 0);
        var dome = mesh(head, keep(new T.SphereGeometry(0.32, 24, 12, 0, PI * 2, 0, PI / 2)), MAT.brass, 0, 0.7, 0);
        dome.scale.y = 0.8;
        ball(head, 0.06, MAT.brassDark, 0, 0.99, 0);
      } else if (fig.top === "helmet") {
        var hel = mesh(head, keep(new T.SphereGeometry(0.46, 24, 12, 0, PI * 2, 0, PI / 2)), MAT.helmet, 0, 0.6, 0);
        hel.scale.set(1, 0.62, 0.9);
        mesh(head, rbox(0.1, 0.08, 0.86, 0.035), MAT.brassDark, 0, 0.88, 0);
      } else if (fig.top === "loupe") {
        var stalk = mesh(head, keep(cylGeo(0.02, 0.02, 0.36, 8)), MAT.iron, 0.36, 0.78, 0);
        stalk.rotation.z = -0.35;
        ring(head, 0.15, 0.03, MAT.brass, 0.46, 1.04, 0);
        mesh(head, keep(new T.CircleGeometry(0.135, 24)), MAT.glass, 0.46, 1.04, 0, false);
      } else if (fig.top === "antennae") {
        [-0.24, 0.24].forEach(function (x) {
          var a = mesh(head, keep(cylGeo(0.014, 0.014, 0.4, 8)), MAT.iron, x, 0.83, 0);
          a.rotation.z = -x * 0.6;
          ball(head, 0.05, MAT.brass, x * 1.32, 1.02, 0);
        });
      } else if (fig.top === "brow") {
        [-0.2, 0.2].forEach(function (x) {
          var brow = mesh(head, rbox(0.32, 0.07, 0.08, 0.03), MAT.brassDark, x, 0.55, 0.36);
          brow.rotation.z = x < 0 ? -0.22 : 0.22;
        });
        mesh(head, rbox(0.5, 0.1, 0.5, 0.05), MAT.brassDark, 0, 0.7, 0);
      } else if (fig.top === "dial") {
        ring(chest, 0.1, 0.025, MAT.brass, 0.3, 0.46, 0.34);
        var face = mesh(chest, keep(new T.CircleGeometry(0.09, 20)), MAT.paper, 0.3, 0.46, 0.345, false);
        face.rotation.y = 0.35;
        mesh(head, keep(cylGeo(0.1, 0.1, 0.14, 20)), MAT.brassDark, 0, 0.72, 0);
      } else if (fig.top === "badge") {
        var shield = mesh(chest, keep(cylGeo(0.19, 0.19, 0.05, 6)), MAT.brassDark, -0.28, 0.46, 0.34);
        shield.rotation.x = PI / 2;
        mesh(head, rbox(0.6, 0.12, 0.6, 0.06), MAT.iron, 0, 0.7, 0);
      } else if (fig.top === "pipe") {
        mesh(chest, keep(cylGeo(0.07, 0.07, 1.0, 14)), MAT.brassDark, 0.46, 0.72, -0.34);
        var elbow = ball(chest, 0.1, MAT.brass, 0.46, 1.24, -0.34);
        elbow.scale.y = 0.07;
        mesh(head, keep(cylGeo(0.17, 0.22, 0.16, 20)), MAT.brass, 0, 0.72, 0);
      } else {
        ball(head, 0.08, MAT.brassDark, 0, 0.7, 0);
      }

      [-1, 1].forEach(function (s) {
        var n = s < 0 ? "L" : "R";
        var sh = group(chest, s * 0.62, 0.47, 0);
        ball(sh, 0.17, MAT.brassDark, 0, 0, 0);
        var ua = group(sh);
        mesh(ua, keep(new T.CapsuleGeometry(0.09, 0.5, 4, 12)), MAT.brass, 0, -0.35, 0);
        var fa = group(ua, 0, -0.7, 0);
        ball(fa, 0.11, MAT.iron, 0, 0, 0);
        mesh(fa, keep(new T.CapsuleGeometry(0.085, 0.42, 4, 12)), MAT.brass, 0, -0.31, 0);
        var cuff = ring(fa, 0.095, 0.025, MAT.brassDark, 0, -0.52, 0);
        cuff.rotation.x = PI / 2;
        var hand = group(fa, 0, -0.64, 0);
        mesh(hand, rbox(0.21, 0.24, 0.13, 0.07), MAT.iron, 0, -0.06, 0);
        bones["sh" + n] = sh;
        bones["ua" + n] = ua;
        bones["fa" + n] = fa;
        bones["hand" + n] = hand;
      });
      bones.pelvis = pelvis;
      bones.spine = spine;
      bones.chest = chest;
      bones.neck = neck;
      bones.head = head;

      var rest = {};
      Object.keys(bones).forEach(function (k) {
        rest[k] = { rot: bones[k].rotation.clone(), pos: bones[k].position.clone() };
      });
      // hvilestilling: hænderne på bordet
      ["L", "R"].forEach(function (n) {
        var s = n === "L" ? -1 : 1;
        rest["ua" + n].rot.set(-1.2, 0, s * 0.06);
        rest["fa" + n].rot.set(-0.25, 0, 0);
      });
      return { root: root, bones: bones, rest: rest, eyeMat: eyeMat, eyes: eyes, own: own };
    }

    // ---------------- Tilstand ----------------
    var seats = [];
    var byId = {};
    var tokens = [];
    var desc = null;
    var signature = "";
    var now = 0;
    var reduced = false;
    var rafId = 0;
    var lastTs = 0;
    var acc = 0;
    var frames = 0;
    var dirty = true;
    var disposed = false;
    var phaseSeed = 0;

    var v1 = new T.Vector3();
    var v2 = new T.Vector3();
    var tmpCol = new T.Color();
    var tokenGeo = keep(rbox(0.34, 0.05, 0.24, 0.02));
    var tokenMat = new T.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffb040, emissiveIntensity: 1.7, roughness: 0.4 });
    mats.push(tokenMat);

    function disposeSeats() {
      seats.forEach(function (s) {
        scene.remove(s.root);
        scene.remove(s.plate);
        // robottens egne geometrier frigives; de delte (afrundede kasser) lægges op på grafikkortet igen, hvis de bruges igen
        [s.root, s.plate].forEach(function (o) {
          o.traverse(function (c) {
            if (!c.geometry) return;
            c.geometry.dispose();
            if (!c.geometry.userData.shared) geos.delete(c.geometry);
          });
        });
        s.own.forEach(function (m) {
          m.dispose();
        });
      });
      seats = [];
      byId = {};
      tokens.forEach(function (k) {
        scene.remove(k.m);
      });
      tokens = [];
    }

    function buildSeats(list) {
      disposeSeats();
      list.forEach(function (d) {
        var rb = buildRobot(d.figure, opts.colorOf(d.color));
        var a = (d.angle * PI) / 180;
        rb.root.position.set(SEAT_R * Math.sin(a), 0, -SEAT_R * Math.cos(a));
        rb.root.rotation.y = -a; // vendt mod bordets midte
        scene.add(rb.root);
        // navneskiltet på bordet foran stolen; teksten er HTML oven på
        var plate = new T.Group();
        plate.position.set(PLATE_R * Math.sin(a), TABLE_Y + 0.02, -PLATE_R * Math.cos(a));
        plate.rotation.y = Math.atan2(-plate.position.x * 0.2, 10);
        mesh(plate, rbox(0.9, 0.08, 0.34, 0.03), MAT.brass, 0, 0.04, 0);
        scene.add(plate);
        var s = {
          id: d.id, root: rb.root, bones: rb.bones, rest: rb.rest, eyeMat: rb.eyeMat, eyes: rb.eyes, own: rb.own, plate: plate,
          base: { name: "hvile", t0: -10, loop: false }, prev: null, cue: null, gazeKind: { kind: "centre", seatId: null }, eyeName: "calm",
          g: { sw: 0, tw: 0, hy: 0, hp: 0, ex: 0, ey: 0 }, gazeErr: 0, eyeCol: new T.Color(EYE.calm), eyeI: 1.2, phase: (phaseSeed += 1.7),
        };
        seats.push(s);
        byId[s.id] = s;
      });
      scene.updateMatrixWorld(true);
    }

    function live() {
      return Boolean(desc && desc.motion === "live") && !reduced;
    }

    // Skift grundpositur: den forrige tones ud, den nye ind.
    function setBase(s, name, loop) {
      if (!CLIPS[name]) name = "hvile";
      if (s.base.name === name) {
        s.base.loop = loop;
        return;
      }
      s.prev = { name: s.base.name, t0: s.base.t0, loop: false, out: now, yaw: s.base.yaw || 0 };
      s.base = { name: name, t0: now, loop: loop, yaw: 0 };
    }

    function setScene(next, o) {
      reduced = Boolean(o && o.reducedMotion);
      var colors = next.seats.map(function (d) {
        return opts.colorOf(d.color);
      });
      var sig = next.seats.map(function (d, i) { return d.id + ":" + d.figure + ":" + colors[i] + ":" + d.angle; }).join("|");
      desc = next;
      var rebuilt = sig !== signature;
      if (rebuilt) {
        signature = sig;
        buildSeats(next.seats);
      }
      next.seats.forEach(function (d) {
        var s = byId[d.id];
        if (!s) return;
        setBase(s, d.pose.clip, d.pose.loop);
        s.gazeKind = d.gaze;
        s.eyeName = d.eye;
      });
      seats.forEach(function (s) {
        if (CLIPS[s.base.name].aim !== undefined) s.base.yaw = aimYaw(s, s.gazeKind);
      });
      if (next.phase === "stopped") {
        seats.forEach(function (s) {
          s.cue = null;
        });
        tokens.forEach(function (k) {
          scene.remove(k.m);
        });
        tokens = [];
      }
      setSheets(trayIn, next.io && next.io.in.count);
      setSheets(trayOut, next.io && next.io.out.count);
      dirty = true;
      if (rebuilt) snap(); // nye robotter står straks rigtigt, uden at glide på plads
      else wake();
    }

    function setSheets(tr, n) {
      tr.sheets.forEach(function (m, i) {
        m.visible = i < (n || 0);
      });
    }

    // ---------------- Blik ----------------
    function targetVec(look, s, out) {
      if (look.kind === "user") return out.copy(camera.position);
      if (look.kind === "seat" && byId[look.seatId]) {
        byId[look.seatId].bones.head.getWorldPosition(out);
        out.y += 0.3;
        return out;
      }
      if (look.kind === "down") return out.set(s.plate.position.x * 0.8, TABLE_Y, s.plate.position.z * 0.8);
      return out.set(0, TABLE_Y + 0.5, 0);
    }

    function aimYaw(s, look) {
      targetVec(look, s, v1);
      s.root.updateMatrixWorld(true);
      var loc = s.root.worldToLocal(v1.clone());
      var sh = s.root.worldToLocal(s.bones.shR.getWorldPosition(v2).clone());
      return clamp(Math.atan2(loc.x - sh.x, loc.z - sh.z), -1.3, 1.3);
    }

    // Blikket i tre lag: øjnene hurtigst, så hoved og overkrop, og stolen drejer kun, når det ikke rækker.
    function updateGaze(s, dt, instant) {
      var look = s.cue && s.cue.gaze ? s.cue.gaze : s.gazeKind;
      targetVec(look, s, v1);
      s.bones.head.getWorldPosition(v2);
      var loc = s.root.worldToLocal(v1.clone());
      var hl = s.root.worldToLocal(v2.clone());
      var dx = loc.x - hl.x;
      var dy = loc.y - hl.y;
      var dz = loc.z - hl.z;
      var Y = Math.atan2(dx, dz);
      var P = Math.atan2(-dy, Math.hypot(dx, dz));
      var swv = clamp(Math.sign(Y) * Math.max(0, Math.abs(Y) - 0.96), -0.61, 0.61);
      var rem = Y - swv;
      var tw = clamp(rem * 0.25, -0.26, 0.26);
      var hy = clamp(rem - tw, -1.22, 1.22);
      var ex = rem - tw - hy;
      var hp = clamp(P, -0.44, 0.44);
      var ey = P - hp;
      var quick = instant || reduced;
      var kH = quick ? 1 : 1 - Math.exp(-8 * dt);
      var kE = quick ? 1 : 1 - Math.exp(-22 * dt);
      var kS = quick ? 1 : 1 - Math.exp(-6 * dt);
      var g = s.g;
      g.sw += (swv - g.sw) * kS;
      g.tw += (tw - g.tw) * kH;
      g.hy += (hy - g.hy) * kH;
      g.hp += (hp - g.hp) * kH;
      g.ex += (ex - g.ex) * kE;
      g.ey += (ey - g.ey) * kE;
      s.gazeErr = Math.abs(swv - g.sw) + Math.abs(hy - g.hy) + Math.abs(hp - g.hp) + Math.abs(ex - g.ex);
    }

    // ---------------- Positur ----------------
    var FADE_IN = 0.22;
    var FADE_OUT = 0.26;

    function applyLayer(s, name, t, w, yaw) {
      if (w <= 0) return;
      var P = CLIPS[name].pose(t, yaw || 0);
      var B = s.bones;
      var k;
      var a;
      if (P.abs) {
        for (k in P.abs) {
          a = P.abs[k];
          var r = B[k].rotation;
          r.x += (a[0] - r.x) * w;
          r.y += (a[1] - r.y) * w;
          r.z += (a[2] - r.z) * w;
        }
      }
      if (P.add) {
        for (k in P.add) {
          a = P.add[k];
          B[k].rotation.x += a[0] * w;
          B[k].rotation.y += a[1] * w;
          B[k].rotation.z += a[2] * w;
        }
      }
      if (P.pos) {
        for (k in P.pos) {
          a = P.pos[k];
          B[k].position.x += a[0] * w;
          B[k].position.y += a[1] * w;
          B[k].position.z += a[2] * w;
        }
      }
    }

    // Tiden i et klip: gentagne klip løber kun, mens scenen er i gang; ellers står de i deres udgangsstilling.
    // Klip, der ender i en stilling (hånd op, sunket, læn tilbage, sluk), bliver stående i den.
    function clipTime(c) {
      if (LOOPING[c.name]) return c.loop && live() ? now - c.t0 : 0;
      if (reduced) return 10;
      return Math.min(now - c.t0, 10);
    }

    function cueWeight(c) {
      var t = now - c.t0;
      var fin = reduced ? 0.01 : FADE_IN;
      var fout = reduced ? 0.01 : FADE_OUT;
      return smooth(t / fin) * smooth((c.dur - t) / fout);
    }

    function applyPose(s, dt) {
      var B = s.bones;
      var R = s.rest;
      var k;
      for (k in B) {
        B[k].rotation.copy(R[k].rot);
        B[k].position.copy(R[k].pos);
      }
      var cw = s.cue ? cueWeight(s.cue) : 0;
      var inW = reduced ? 1 : smooth((now - s.base.t0) / FADE_IN);
      if (s.prev) {
        var outW = reduced ? 0 : 1 - smooth((now - s.prev.out) / FADE_OUT);
        if (outW <= 0) s.prev = null;
        else applyLayer(s, s.prev.name, 10, outW * (1 - cw), s.prev.yaw);
      }
      applyLayer(s, s.base.name, clipTime(s.base), inW * (1 - cw), s.base.yaw);
      if (s.cue) {
        applyLayer(s, s.cue.name, reduced ? Math.min(s.cue.dur / 2, 1) : now - s.cue.t0, cw, s.cue.yaw);
        if (now - s.cue.t0 >= s.cue.dur) s.cue = null;
      }
      // vejrtrækning, kun mens noget faktisk er i gang
      if (live()) {
        B.chest.scale.y = 1 + 0.014 * Math.sin((now * PI) / 2 + s.phase);
        B.head.rotation.z += 0.012 * Math.sin(now * 0.7 + s.phase);
      } else B.chest.scale.y = 1;
      var g = s.g;
      B.sw.rotation.y = g.sw;
      B.spine.rotation.y += g.tw;
      B.head.rotation.y += g.hy;
      B.head.rotation.x += g.hp;
      B.shL.rotation.y -= g.sw * 0.7;
      B.shR.rotation.y -= g.sw * 0.7;
      s.eyes.forEach(function (e) {
        e.m.position.x = e.bx + clamp(g.ex / 0.5, -1, 1) * e.rx;
        e.m.position.y = e.by - clamp(g.ey / 0.4, -1, 1) * e.ry;
      });
      var eyeName = s.cue && s.cue.eye ? s.cue.eye : s.eyeName;
      tmpCol.set(EYE[eyeName] === undefined ? EYE.calm : EYE[eyeName]);
      var blend = reduced ? 1 : 1 - Math.exp(-10 * dt);
      s.eyeCol.lerp(tmpCol, blend);
      var wantI = eyeName === "off" ? 0 : 1.2 + (live() && eyeName === "working" ? 0.4 * Math.sin(now * 4) : 0);
      s.eyeI += (wantI - s.eyeI) * blend;
      s.eyeMat.emissive.copy(s.eyeCol);
      s.eyeMat.emissiveIntensity = s.eyeI;
      s.eyeErr = Math.abs(s.eyeCol.r - tmpCol.r) + Math.abs(s.eyeCol.g - tmpCol.g) + Math.abs(s.eyeCol.b - tmpCol.b) + (live() ? 0 : Math.abs(wantI - s.eyeI));
    }

    // ---------------- Engangsbevægelser ----------------
    function play(cues) {
      if (disposed || !desc || desc.phase === "stopped") return;
      if (reduced) return; // med reduceret bevægelse siger positur, øjne og skiltets ord det hele
      if (document.hidden) return; // et vindue, der ikke vises, gemmer ikke bevægelser til senere
      cues.forEach(function (c) {
        var s = byId[c.seatId];
        if (!s || !CLIPS[c.clip]) return;
        var def = CLIPS[c.clip];
        s.cue = { name: c.clip, t0: now, dur: Math.min(def.dur || 1, 1.5), gaze: c.gaze, eye: c.eye, yaw: def.aim !== undefined ? aimYaw(s, c.gaze) : 0 };
        if (c.token && byId[c.token.fromId] && byId[c.token.toId] && !reduced) {
          var m = new T.Mesh(tokenGeo, tokenMat);
          m.visible = false;
          scene.add(m);
          var from = byId[c.token.fromId].plate.position.clone();
          var to = byId[c.token.toId].plate.position.clone();
          from.y = to.y = TABLE_Y + 0.25;
          tokens.push({ m: m, from: from, to: to, t0: now + 0.35, dur: 0.75 });
        }
      });
      wake();
    }

    function updateTokens() {
      tokens = tokens.filter(function (k) {
        var t = (now - k.t0) / k.dur;
        if (t < 0) return true;
        if (t >= 1) {
          scene.remove(k.m);
          return false;
        }
        k.m.visible = true;
        k.m.position.lerpVectors(k.from, k.to, t);
        k.m.position.y += Math.sin(t * PI) * 0.7;
        k.m.rotation.y = t * 4;
        return true;
      });
    }

    // ---------------- Løkken ----------------
    function busy() {
      if (dirty || tokens.length) return true;
      if (live()) return true;
      return seats.some(function (s) {
        if (s.cue || s.prev || s.gazeErr > 0.002 || s.eyeErr > 0.02) return true;
        if (reduced) return false;
        var age = now - s.base.t0;
        return !LOOPING[s.base.name] ? age < (CLIPS[s.base.name].settle || CLIPS[s.base.name].dur || FADE_IN) + 0.05 : age < FADE_IN + 0.05;
      });
    }

    function step(dt) {
      seats.forEach(function (s) {
        updateGaze(s, dt, false);
        applyPose(s, dt);
      });
      updateTokens();
    }

    function draw() {
      renderer.render(scene, camera);
      frames += 1;
    }

    function tick(ts) {
      rafId = 0;
      if (disposed) return;
      var dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 1 / 30;
      lastTs = ts;
      acc += dt;
      if (acc >= 1 / 31) {
        now += acc;
        step(acc);
        acc = 0;
        dirty = false;
        draw();
        if (!busy()) {
          lastTs = 0;
          return; // intet bevæger sig: ingen flere billeder, før noget ændrer sig
        }
      }
      rafId = requestAnimationFrame(tick);
    }

    function wake() {
      if (disposed || rafId) return;
      if (document.hidden) {
        snap();
        return;
      }
      lastTs = 0;
      acc = 1 / 31;
      rafId = requestAnimationFrame(tick);
    }

    // Spring til slutstillingen og tegn ét billede (nyt bord, ny størrelse eller et vindue, der ikke vises).
    function snap() {
      if (disposed || !desc) return;
      now += 10;
      seats.forEach(function (s) {
        s.cue = null;
        s.prev = null;
      });
      tokens.forEach(function (k) {
        scene.remove(k.m);
      });
      tokens = [];
      for (var i = 0; i < 3; i++) {
        seats.forEach(function (s) {
          s.root.updateMatrixWorld(true);
          updateGaze(s, 1, true);
          s.eyeCol.set(EYE[s.eyeName] === undefined ? EYE.calm : EYE[s.eyeName]);
          s.eyeI = s.eyeName === "off" ? 0 : 1.2;
          applyPose(s, 1);
        });
      }
      dirty = false;
      draw();
      if (live() && !document.hidden && !rafId) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    }

    // ---------------- Størrelse og ankerpunkter til HTML-laget ----------------
    function resize(w, h) {
      if (disposed || !w || !h) return;
      size = { w: w, h: h };
      renderer.setSize(w, h, false);
      var aspect = w / h;
      camera.aspect = aspect;
      camera.fov = (2 * Math.atan(Math.max(BASE_HALF_TAN / aspect, Math.tan((19.5 * PI) / 180))) * 180) / PI;
      camera.position.set(0, 7.6, 11.2);
      camera.lookAt(0, 2.0, 0.2); // luft over hovederne til navneskiltene
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      dirty = true;
      snap();
    }

    function project(x, y, z) {
      v1.set(x, y, z).project(camera);
      return { x: (v1.x * 0.5 + 0.5) * size.w, y: (-v1.y * 0.5 + 0.5) * size.h };
    }

    // Pixelpunkter i lærredet: over hver robots hoved (navneskiltets underkant) og midt på bordet. De flytter sig ikke, mens robotterne bevæger sig.
    function anchors() {
      var out = { seats: {}, plates: {}, centre: project(0, TABLE_Y + 0.05, 0.9) };
      seats.forEach(function (s) {
        out.seats[s.id] = project(s.root.position.x, HEAD_TOP_Y, s.root.position.z);
        out.plates[s.id] = project(s.plate.position.x, TABLE_Y + 0.25, s.plate.position.z); // overdragelsens vej (pilemærkerne)
      });
      return out;
    }

    function onVisible() {
      if (!document.hidden) {
        dirty = true;
        wake();
      }
    }
    function onLost(e) {
      e.preventDefault();
      if (!disposed && opts.onLost) opts.onLost();
    }
    document.addEventListener("visibilitychange", onVisible);
    canvas.addEventListener("webglcontextlost", onLost);

    function dispose() {
      if (disposed) return;
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      document.removeEventListener("visibilitychange", onVisible);
      canvas.removeEventListener("webglcontextlost", onLost);
      disposeSeats();
      geos.forEach(function (g) {
        g.dispose();
      });
      mats.forEach(function (m) {
        m.dispose();
      });
      texs.forEach(function (t) {
        t.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
    }

    // Til prøver: hvad tegneren faktisk viser, og om den tegner.
    function stats() {
      return {
        frames: frames,
        running: Boolean(rafId),
        reduced: reduced,
        triangles: renderer.info.render.triangles,
        drawCalls: renderer.info.render.calls,
        tokens: tokens.length,
        seats: seats.map(function (s) {
          return { id: s.id, base: s.base.name, loop: Boolean(s.base.loop), cue: s.cue ? s.cue.name : null, eye: s.eyeName, gaze: s.gazeKind.kind };
        }),
      };
    }

    return { setScene: setScene, play: play, resize: resize, anchors: anchors, snap: snap, stats: stats, dispose: dispose };
  }

  window.RundbordScene3d = { create: create, CLIP_NAMES: Object.keys(CLIPS), FIGURE_NAMES: Object.keys(FIGURES) };
})();
