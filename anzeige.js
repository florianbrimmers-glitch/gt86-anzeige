"use strict";
/* Handy-Anzeige: Bild zeichnen, Live-Verbindung zum CAN-Stick (nur zuhören), Aufnahmen abspielen.
   Gerechnet wird in kern.js (wie im Display), mit dem Stick gesprochen nur in slcan.js. */

(function () {
  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const { Kern, E, STATUS, MARKE } = GT86Kern;
  const S = GT86Slcan;

  const KOPF = "zeit_s,id_hex,extended,dlc,daten_hex,fehler,typ";
  // Gebaut und gedacht für Chrome. Andere Browser auf Android (Samsung Internet u. a.) werden erkannt und gemeldet.
  const UA = navigator.userAgent;
  const BROWSER = {
    android: /Android/i.test(UA),
    samsung: /SamsungBrowser/i.test(UA),
    chrome: /Chrome\//.test(UA) && !/SamsungBrowser|EdgA|OPR|YaBrowser|Firefox|DuckDuckGo/i.test(UA),
  };
  const AUFNAHME_GRENZE = 100 * 1024 * 1024;   // darüber wird gespeichert und beendet (etwa 50 Minuten, Speicher des Handys)
  const BALKEN_W = 172;

  /* ---------- Bild ---------- */
  const merk = new Map();
  function text(id, s) { if (merk.get(id) !== s) { merk.set(id, s); $(id).textContent = s; } }
  function attr(id, name, wert) { const k = id + "|" + name; if (merk.get(k) !== wert) { merk.set(k, wert); $(id).setAttribute(name, wert); } }
  function klasse(id, name, an) { const k = id + "." + name; if (merk.get(k) !== an) { merk.set(k, an); $(id).classList.toggle(name, an); } }
  function svg(name, attrs, eltern) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (eltern) eltern.appendChild(e);
    return e;
  }
  const ganzzahl = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
  function komma(x, stellen) { return x.toFixed(stellen).replace(".", ",").replace("-", "−"); }
  function zeitText(s) {
    s = Math.max(0, Math.floor(s));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }

  let segmente = [];
  let segAn = 0;
  let breite = 800;          // Breite des Bildes in Bildpunkten des Entwurfs (Höhe immer 480)
  function baueDrehzahlbalken() {
    const g = $("dz-balken"), skala = $("dz-skala");
    g.textContent = ""; skala.textContent = "";
    segmente = []; segAn = 0;
    const rechts = breite - 28;
    const n = E.DZ_MAX / 100, schritt = (rechts - 28) / n;
    for (let i = 0; i < n; i++) {
      const h = 26 + (i / (n - 1)) * 46;
      const zone = i * 100 >= E.DZ_ROT ? "rot" : i * 100 >= E.DZ_GELB ? "gelb" : "norm";
      segmente.push(svg("rect", { x: (28 + i * schritt).toFixed(2), y: (98 - h).toFixed(2),
        width: (schritt - 2).toFixed(2), height: h.toFixed(2), rx: 1.5, class: "seg " + zone }, g));
    }
    for (let k = 0; k <= E.DZ_MAX / 1000; k++) {
      const x = 28 + k * 10 * schritt - (k === E.DZ_MAX / 1000 ? 2 : 1);
      svg("line", { x1: x, y1: 101, x2: x, y2: 107, class: "dz-strich" }, skala);
      const anker = k === 0 ? "start" : k === E.DZ_MAX / 1000 ? "end" : "middle";
      svg("text", { x: k === 0 ? 28 : k === E.DZ_MAX / 1000 ? rechts : x, y: 122, "text-anchor": anker, class: "dz-ziffer" }, skala).textContent = String(k);
    }
  }

  /* Breite des Bildes an den Platz anpassen. Quer im Vollbild ist der Handy-Bildschirm breiter als 800 × 480:
     dann rücken die drei Spalten auseinander, Drehzahlbalken und Leuchten werden breiter. Nichts wird verzerrt. */
  function passeBreiteAn() {
    const r = $("geraet").getBoundingClientRect();
    const W = r.height > 0 ? Math.max(800, Math.min(1400, Math.round(480 * r.width / r.height))) : 800;
    if (W === breite && segmente.length) return false;
    breite = W;
    const extra = W - 800;
    $("anzeige").setAttribute("viewBox", "0 0 " + W + " 480");
    $("hintergrund").setAttribute("width", String(W));
    $("spalte-mitte").setAttribute("transform", "translate(" + extra / 2 + ",0)");
    $("spalte-rechts").setAttribute("transform", "translate(" + extra + ",0)");
    $("hinweis").setAttribute("x", String(W - 28));
    $("dz-einheit").setAttribute("x", String(W - 28));
    baueDrehzahlbalken();
    const luecke = 16, bw = (W - 56 - 4 * luecke) / 5;     // bei 800: 136 breit, wie im Entwurf
    ["lampe-licht", "lampe-fernlicht", "lampe-handbremse", "lampe-bremse", "lampe-kupplung"].forEach((id, i) => {
      $(id).setAttribute("transform", "translate(" + (28 + i * (bw + luecke)).toFixed(1) + ",412)");
      $(id).querySelector(".lampe-flaeche").setAttribute("width", bw.toFixed(1));
    });
    return true;
  }

  function temperatur(kurz, da, wert, marke, anteil) {
    text(kurz + "-wert", da ? String(wert) : "--");
    attr(kurz + "-balken", "width", da ? (anteil * BALKEN_W).toFixed(1) : "0");
    klasse(kurz + "-marke", "kalt", da && marke === MARKE.KALT);
    klasse(kurz + "-marke", "heiss", da && marke === MARKE.HEISS);
    klasse(kurz + "-balken", "rot", da && marke === MARKE.HEISS);
    const beschriftung = !da ? "" : marke === MARKE.KALT ? "KALT" : marke === MARKE.HEISS ? "▲ HEISS" : "";
    const k = kurz + "-marke#text";
    if (merk.get(k) !== beschriftung) { merk.set(k, beschriftung); $(kurz + "-marke").querySelector("text").textContent = beschriftung; }
  }

  /* Ein Bild aus dem Ergebnis von kern.bild() zeichnen. */
  function zeichne(b) {
    const an = b.dz_da ? b.dz_segmente : 0;
    if (an !== segAn) {
      for (let i = Math.min(an, segAn); i < Math.max(an, segAn); i++) segmente[i].classList.toggle("an", i < an);
      segAn = an;
    }
    text("dz-wert", b.dz_da ? ganzzahl.format(b.dz) : "--");
    text("tempo", b.tempo_da ? String(b.tempo) : "--");
    text("gang", b.gang === "-" ? "–" : b.gang);
    temperatur("wasser", b.wasser_da, b.wasser, b.wasser_marke, b.wasser_anteil);
    temperatur("oel", b.oel_da, b.oel, b.oel_marke, b.oel_anteil);
    text("aussen-wert", b.aussen_da ? komma(b.aussen, 1) : "--");
    ["rad-vl", "rad-vr", "rad-hl", "rad-hr"].forEach((id, i) => text(id, b.rad_da[i] ? String(b.rad[i]) : "--"));
    text("drift-wert", b.drift_da ? "≈ " + b.drift_betrag + "°" : "--");
    attr("fahrtpfeil", "transform", "rotate(" + b.pfeil_grad.toFixed(1) + ")");
    klasse("fahrtpfeil", "aus", !b.drift_da);
    text("gas-wert", b.gas_da ? String(b.gas) : "--");
    attr("gas-balken", "width", b.gas_da ? (b.gas_anteil * BALKEN_W).toFixed(1) : "0");
    text("bremse-wert", b.druck_da ? String(b.druck) : "--");
    attr("bremse-balken", "width", b.druck_da ? (b.druck_anteil * BALKEN_W).toFixed(1) : "0");
    klasse("lampe-licht", "an", b.licht);
    klasse("lampe-fernlicht", "an", b.fernlicht);
    klasse("lampe-handbremse", "an", b.handbremse);
    klasse("lampe-bremse", "an", b.bremse);
    klasse("lampe-kupplung", "an", b.kupplung);
    text("status", b.status === STATUS.KEINE_DATEN ? "KEINE DATEN" : b.status === STATUS.ZUENDUNG_AUS ? "ZÜNDUNG AUS" : b.status === STATUS.MOTOR_AUS ? "MOTOR AUS" : "");
  }

  function hinweis(s, art) {
    text("hinweis", s);
    klasse("hinweis", "an", art === "an");
    klasse("hinweis", "warnung", art === "warnung");
  }

  /* ---------- Bildschirm wach halten ---------- */
  let wachSperre = null, wachGewuenscht = false, wachAnfrage = false;
  async function wachHalten(an) {
    wachGewuenscht = an;
    try {
      if (an && !wachSperre && !wachAnfrage && navigator.wakeLock && document.visibilityState === "visible") {
        wachAnfrage = true;
        const sperre = await navigator.wakeLock.request("screen");
        wachAnfrage = false;
        sperre.addEventListener("release", () => { if (wachSperre === sperre) wachSperre = null; });
        wachSperre = sperre;
        if (!wachGewuenscht) { wachSperre = null; await sperre.release(); }   // inzwischen abbestellt
      } else if (!an && wachSperre) { const s = wachSperre; wachSperre = null; await s.release(); }
    } catch (e) { wachAnfrage = false; }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && wachGewuenscht) wachHalten(true); });

  /* ---------- Speichern ---------- */
  function stempel() {
    const d = new Date(), z = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
  }
  /* Übergibt die Datei an Chrome zum Ablegen in „Downloads“. Ob Chrome sie wirklich abgelegt hat, erfährt die
     Seite nicht. Deshalb bleibt die Aufnahme danach im Browser-Speicher und lässt sich noch einmal speichern.
     teile: Blobs, die schon mit Zeilenende enden. */
  function speichere(teile, name) {
    const blob = new Blob([KOPF + "\r\n", ...teile], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
  }

  /* ---------- Zwischensicherung im Speicher des Browsers (IndexedDB) ----------
     Während einer Aufnahme landet alle 10.000 Zeilen (etwa 10 s) ein Stück im Speicher des Browsers auf dem
     Handy (nicht im Netz). Beendet Android Chrome im Hintergrund, bietet die Seite beim nächsten Öffnen an,
     die Aufnahme bis zum letzten gesicherten Stück zu speichern. Eine gespeicherte Aufnahme bleibt dort, bis
     eine neue beginnt oder sie verworfen wird. */
  const DB = { db: null, versuch: null };
  function dbOeffnen() {
    if (DB.versuch) return DB.versuch;
    DB.versuch = new Promise((ok) => {
      let r;
      try { r = indexedDB.open("gt86-handy", 1); } catch (e) { ok(null); return; }
      r.onupgradeneeded = () => {
        r.result.createObjectStore("aufnahmen", { keyPath: "name" });
        r.result.createObjectStore("teile", { keyPath: ["name", "nr"] });
      };
      r.onsuccess = () => { DB.db = r.result; ok(DB.db); };
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    });
    return DB.versuch;
  }
  /* Führt arbeit(stores) in einer Transaktion aus. Liefert das Ergebnis der letzten Anfrage oder wirft. */
  async function dbTx(namen, art, arbeit) {
    const db = await dbOeffnen();
    if (!db) throw new Error("Browser-Speicher nicht verfügbar");
    return new Promise((ok, fehler) => {
      const tx = db.transaction(namen, art);
      let ergebnis;
      const anfrage = arbeit(...namen.map((n) => tx.objectStore(n)));
      if (anfrage) anfrage.onsuccess = () => { ergebnis = anfrage.result; };
      tx.oncomplete = () => ok(ergebnis);
      tx.onerror = () => fehler(tx.error);
      tx.onabort = () => fehler(tx.error || new Error("abgebrochen"));
    });
  }
  const teileBereich = (name) => IDBKeyRange.bound([name, 0], [name, Number.MAX_SAFE_INTEGER]);
  const dbKopf = (k) => dbTx(["aufnahmen"], "readwrite", (s) => s.put(k));
  const dbTeil = (name, nr, blob) => dbTx(["teile"], "readwrite", (s) => s.put({ name, nr, blob }));
  const dbAlle = () => dbTx(["aufnahmen"], "readonly", (s) => s.getAll());
  const dbTeileVon = (name) => dbTx(["teile"], "readonly", (s) => s.getAll(teileBereich(name)))
    .then((t) => t.sort((a, b) => a.nr - b.nr).map((x) => x.blob));
  const dbLoeschen = (name) => dbTx(["aufnahmen", "teile"], "readwrite", (a, t) => { a.delete(name); t.delete(teileBereich(name)); });

  /* ---------- Live ---------- */
  const L = { stick: null, kern: new Kern(), aus: null, t0: 0, laeuft: false,
              aufnahme: null, aufnahmeStart: 0, letzteFrames: 0, rate: 0, naechsteZaehlung: 0,
              letzte: null, bildMeldung: null, unlesbarStick: 0, wegVerlust: false };
  const STUECK = 10000;   // Zeilen je gesichertem Stück (etwa 10 s)
  const HINWEIS_BUSFEHLER = "Mögliche Ursachen: der 120-Ω-Schalter am Stick ist AN, H und L sind vertauscht, " +
    "die Masse fehlt oder ein Kabel sitzt locker. Bitte prüfen, bevor es weitergeht.";

  function schritt(id, zustand, detail) {
    const li = $(id);
    li.classList.toggle("ok", zustand === "ok");
    li.classList.toggle("nein", zustand === "nein");
    let d = li.querySelector(".detail");
    if (detail) { if (!d) { d = document.createElement("span"); d.className = "detail"; li.append(d); } d.textContent = detail; }
    else if (d) d.remove();
  }
  function liveMeldung(s, art) {
    const m = $("live-meldung");
    m.textContent = s;
    m.className = "meldung" + (art ? " " + art : "");
  }
  function knoepfe() {
    const verbunden = !!L.stick;
    $("verbinden").hidden = verbunden;
    $("trennen").hidden = !verbunden;
    $("verbinden").disabled = !$("haken-120").checked || L.verbindet;
    $("haken-120").disabled = verbunden || L.verbindet;
    $("live-zahlen").hidden = !L.laeuft;
    $("aufnahme-zeile").hidden = !L.laeuft;
    $("aufnahme").textContent = L.aufnahme ? "■ Aufnahme beenden und speichern" : "● Aufnahme starten";
    $("aufnahme").classList.toggle("rot", !!L.aufnahme);
  }

  function aufnahmeMeldung(s, art) {
    const m = $("aufnahme-info");
    m.textContent = s;
    m.className = "meldung" + (art ? " " + art : "");
  }

  /* Die Aufnahme liegt in Stücken als Blob im Arbeitsspeicher und zusätzlich im Browser-Speicher. */
  async function aufnahmeNeu() {
    const a = { teile: [], offen: [], zeilen: 0, bytes: 0, luecken: 0, name: stempel(), beginn: new Date().toISOString(),
                sicherung: true, warteschlange: Promise.resolve() };
    // Ältere, schon gespeicherte Aufnahmen aus dem Browser-Speicher entfernen (nicht gespeicherte bleiben)
    try { for (const k of await dbAlle()) if (k.gespeichert) await dbLoeschen(k.name); } catch (e) { /* ohne Speicher geht es auch */ }
    L.letzte = null;
    $("nochmal-speichern").hidden = true;
    sichere(a);
    return a;
  }
  /* Kopf und neue Stücke in den Browser-Speicher schreiben, nacheinander. Klappt das nicht, wird es gemeldet. */
  function sichere(a, blob, nr) {
    // Stand jetzt festhalten: Bis die Schreibarbeit läuft, kommen schon neue Zeilen dazu (noch nicht gesichert)
    const offen = a.offen.length;
    const kopf = { name: a.name, beginn: a.beginn, zeilen: a.zeilen - offen, bytes: a.bytes, luecken: a.luecken,
                   teile: a.teile.length, gespeichert: !!a.gespeichert };
    a.warteschlange = a.warteschlange.then(async () => {
      try {
        if (blob) await dbTeil(a.name, nr, blob);
        await dbKopf(kopf);
      } catch (e) { a.sicherung = false; }
    });
    return a.warteschlange;
  }
  function stueckAbschliessen(a) {
    if (!a.offen.length) return;
    const blob = new Blob([a.offen.join("\r\n") + "\r\n"]);
    a.offen = [];
    a.teile.push(blob);
    sichere(a, blob, a.teile.length - 1);
  }
  function aufnahmeZeile(z) {
    const a = L.aufnahme;
    a.offen.push(z);
    a.zeilen++;
    a.bytes += z.length + 2;
    if (a.offen.length >= STUECK) stueckAbschliessen(a);
    if (a.bytes > AUFNAHME_GRENZE) {
      aufnahmeBeenden("Die Aufnahme hat 100 MB erreicht (etwa 50 Minuten) und wurde beendet.");
      L.bildMeldung = { text: "AUFNAHME VOLL · BEENDET", bis: performance.now() + 120000 };
    }
  }
  /* Vermerkt eine Lücke in der Aufnahme so wie das Display: zeit,,,,<Anzahl als 8 Hex-Stellen>,1,V.
     fehler = 1, deshalb übergehen alle Auswertungen die Zeile. Anzahl 0 heißt: unbekannt. */
  function verlustVermerken(t, anzahl) {
    if (!L.aufnahme) return;
    L.aufnahme.luecken++;
    aufnahmeZeile(`${(t - L.aufnahmeStart).toFixed(6)},,,,${anzahl.toString(16).toUpperCase().padStart(8, "0")},1,V`);
  }

  function zusammenfassung(a) {
    return ganzzahl.format(a.zeilen) + " Zeilen" + (a.luecken ? ", " + a.luecken + "× Lücken (in der Datei vermerkt)" : ", ohne Lücken");
  }
  function aufnahmeBeenden(grund, a = L.aufnahme) {
    if (!a) return;
    if (L.aufnahme === a) L.aufnahme = null;
    const name = "handy_" + a.name + ".csv";
    try {
      stueckAbschliessen(a);
      speichere(a.teile, name);
      a.gespeichert = true;
      sichere(a);
      L.letzte = { name: a.name, teile: a.teile, zeilen: a.zeilen, luecken: a.luecken };
      $("nochmal-speichern").hidden = false;
      aufnahmeMeldung((grund ? grund + "\n" : "") + "An Chrome zum Speichern übergeben: " + name + " (" + zusammenfassung(a) + ")." +
        "\nBitte im Ordner Downloads nachsehen. Fehlt die Datei dort: „Letzte Aufnahme noch einmal speichern“." +
        (a.sicherung ? "" : "\nAchtung: Die Zwischensicherung im Browser hat nicht geklappt."), grund ? "fehler" : "gut");
    } catch (e) {
      aufnahmeMeldung("Die Aufnahme ließ sich nicht speichern: " + e.message +
        (a.sicherung ? "\nSie liegt noch im Browser-Speicher: Seite neu laden, dann „Jetzt speichern“." : ""), "fehler");
    }
    knoepfe();
  }

  /* Beim Öffnen der Seite: Aufnahmen im Browser-Speicher, die nie an Chrome übergeben wurden (Chrome wurde
     beendet, bevor „Aufnahme beenden“ kam), zum Speichern anbieten. Die zuletzt gespeicherte merken. */
  async function restSuchen() {
    let alle;
    try { alle = await dbAlle(); } catch (e) { return; }
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
    const nachName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    const letzte = alle.filter((k) => k.gespeichert).sort(nachName).pop();
    if (letzte && !L.letzte) {
      L.letzte = { name: letzte.name, teile: null, zeilen: letzte.zeilen, luecken: letzte.luecken };
      $("nochmal-speichern").hidden = false;
    }
    const offen = alle.filter((k) => !k.gespeichert && k.teile > 0 && (!L.aufnahme || L.aufnahme.name !== k.name)).sort(nachName);
    $("rest-hinweis").hidden = !offen.length;
    if (!offen.length) return;
    const k = offen[0];
    const datei = "handy_" + k.name + ".csv";
    $("rest-text").textContent = datei + ", gesichert sind " + ganzzahl.format(k.zeilen) + " Zeilen" +
      (k.luecken ? " mit " + k.luecken + "× Lücken" : "") + ". Die letzten Sekunden vor dem Abbruch können fehlen." +
      (offen.length > 1 ? " Danach kommen noch " + (offen.length - 1) + " weitere." : "");
    $("rest-speichern").onclick = async () => {
      try {
        const teile = await dbTeileVon(k.name);
        speichere(teile, datei);
        k.gespeichert = true;
        await dbKopf(k);
        L.letzte = { name: k.name, teile, zeilen: k.zeilen, luecken: k.luecken };
        $("nochmal-speichern").hidden = false;
        aufnahmeMeldung("An Chrome zum Speichern übergeben: " + datei + " (" + zusammenfassung(k) + "). Bitte im Ordner Downloads nachsehen.", "gut");
      } catch (e) {
        aufnahmeMeldung("Speichern ging nicht: " + e.message, "fehler");
      }
      restSuchen();
    };
    $("rest-verwerfen").onclick = async () => {
      if (!confirm("Die Aufnahme " + datei + " endgültig verwerfen? Das lässt sich nicht rückgängig machen.")) return;
      try { await dbLoeschen(k.name); } catch (e) {}
      restSuchen();
    };
  }

  /* Bei Gründen für das Trennen: kurzer Text, der auch im Vollbild oben rechts und in der Mitte steht. */
  const BILD_GRUND = { normal: "GETRENNT", abgezogen: "STICK ABGEZOGEN", busfehler: "GESTOPPT: BUSFEHLER",
                       unterbrochen: "VERBINDUNG UNTERBROCHEN", fehler: "GESTOPPT: FEHLER" };

  /* Erst den Stick schließen (C, höchstens 2 s warten), dann eine laufende Aufnahme speichern. */
  async function trennen(meldung, art, grund) {
    const stick = L.stick;
    if (!stick) return;
    L.laeuft = false;
    L.stick = null;
    const aufnahme = L.aufnahme;
    L.aufnahme = null;                // ab jetzt kommt nichts mehr dazu
    let cAngekommen = false;
    try {
      cAngekommen = await Promise.race([stick.schliessen(), new Promise((r) => setTimeout(() => r("zeit"), 2000))]);
      if (cAngekommen === "zeit") { cAngekommen = false; stick.weg.schliesse().catch(() => {}); }
    } catch (e) {
      cAngekommen = false;
    } finally {
      try { aufnahmeBeenden(grund && grund !== "normal" ? "Die Verbindung wurde beendet." : "", aufnahme); } catch (e) {}
      $("haken-120").checked = false;
      wachHalten(false);
      zeichne(new Kern().bild(0));
      const kurz = BILD_GRUND[grund || "normal"];
      L.stopGrund = kurz;              // bleibt im Bild, bis wieder verbunden wird
      hinweis(kurz, grund && grund !== "normal" ? "warnung" : "");
      text("status", kurz);
      liveMeldung((meldung ? meldung + "\n" : "") + (cAngekommen
        ? "Der Stick wurde mit dem Befehl C geschlossen."
        : "Der Befehl C kam nicht beim Stick an (abgezogen oder keine Antwort). Ohne Strom ist er ohnehin geschlossen."), art);
      knoepfe();
    }
  }

  /* Ablauf beim Verbinden. weg: Verbindung zum Stick (aus slcan.js oder zum Prüfen nachgestellt). */
  async function verbindeMit(holeWeg) {
    if (L.stick || L.verbindet) return;
    if (!$("haken-120").checked) {      // zweite Sperre neben dem gesperrten Knopf
      liveMeldung("Bitte zuerst den Haken setzen: 120-Ω-Schalter am Stick AUS.", "fehler");
      knoepfe();
      return;
    }
    L.verbindet = true;
    L.bildMeldung = null;
    L.stopGrund = null;
    knoepfe();
    for (const id of ["schritt-gefunden", "schritt-firmware", "schritt-zuhoeren"]) schritt(id, "", "");
    liveMeldung("");
    let weg, abgezogen = false;
    const beginn = performance.now();
    try {
      weg = await holeWeg(() => {
        abgezogen = true;
        if (L.stick) trennen("Der Stick wurde abgezogen. Verbindung beendet.", "fehler", "abgezogen");
      });
    } catch (e) {
      L.verbindet = false; knoepfe();
      const sofort = performance.now() - beginn < 700;   // so schnell kann niemand eine Liste schließen
      if (e && e.name === "NotFoundError" && sofort) {
        schritt("schritt-gefunden", "nein");
        liveMeldung("Es kam keine Auswahl-Liste." + (BROWSER.chrome ? "" : " Diese Seite läuft gerade nicht in Chrome: bitte in der App Chrome öffnen.") +
          "\nSonst heißt das meist: Das Handy erkennt den Stick nicht. Sitzen Adapter und Stick fest? Einmal ab- und wieder anstecken." +
          "\nMit „Was sieht das Handy am USB?“ unten lässt sich das prüfen.", "fehler");
      } else if (e && e.name === "NotFoundError") {
        liveMeldung("Kein Stick ausgewählt. Steckt er im Handy? Dann noch einmal tippen und ihn in der Liste wählen.");
      } else { schritt("schritt-gefunden", "nein"); liveMeldung((e && e.message) || String(e), "fehler"); }
      return;
    }
    schritt("schritt-gefunden", "ok", weg.art + ": " + weg.name);
    const stick = new S.Stick(weg);
    let bestaetigung = "";
    try {
      await stick.oeffneNurZuhoeren((art, info) => {
        if (art === "firmware") schritt("schritt-firmware", "ok", info.split("\t").slice(0, 2).join(", ").replace("Board: ", "") + (/Slcan: ?(\S+)/.test(info) ? ", Slcan " + info.match(/Slcan: ?(\S+)/)[1] : ""));
        if (art === "zuhoeren") bestaetigung = info;
      });
    } catch (e) {
      const liste = $("schritt-firmware").classList.contains("ok") ? "schritt-zuhoeren" : "schritt-firmware";
      schritt(liste, "nein");
      try { await weg.schliesse(); } catch (e2) {}
      L.verbindet = false; knoepfe();
      liveMeldung("Abgebrochen: " + e.message + "\n" + (stick.gesendet.includes("OS")
        ? "Der Stick wurde sofort wieder geschlossen (Befehl C)." : "Der CAN-Kanal wurde nicht geöffnet."), "fehler");
      return;
    }
    schritt("schritt-zuhoeren", "ok", "Der Stick meldet: " + bestaetigung);
    L.stick = stick;
    L.verbindet = false;
    L.kern = new Kern();
    L.aus = new S.Auswertung();
    L.t0 = performance.now();
    L.laeuft = true;
    L.letzteFrames = 0; L.rate = 0; L.naechsteZaehlung = 1;
    L.unlesbarStick = 0; L.wegVerlust = false;
    stick.beiFehler = (e) => trennen("Verbindung zum Stick unterbrochen (" + (e.message || e) + ").", "fehler", "unterbrochen");
    stick.starteMitschnitt(beiZeile);
    knoepfe();
    // Abgezogen oder Lesefehler schon während des Verbindens: nicht "verbunden" anzeigen
    if (abgezogen || stick.lesefehler) {
      trennen("Die Verbindung zum Stick ist schon beim Verbinden abgebrochen.", "fehler", "unterbrochen");
      return;
    }
    liveMeldung("Verbunden. Der Stick hört nur zu.", "gut");
    wachHalten(true);
  }

  function beiZeile(z, tms) {
    if (!L.laeuft) return;
    try {
      const t = (tms - L.t0) / 1000;
      const e = L.aus.zeile(z, t);
      if (!e) return;
      if (e.art === "nachricht") {
        // Anfrage-Rahmen (r, R) haben keine Daten: nicht rechnen, nur aufnehmen (wie beim Abspielen und im Display).
        // Die Länge kommt aus den Daten, so wie beim Abspielen einer Datei und im Prüfprogramm des Displays.
        if (e.typ !== "r" && e.typ !== "R") {
          const n = e.daten.length / 2, d = new Uint8Array(8);
          for (let i = 0; i < n && i < 8; i++) d[i] = parseInt(e.daten.substr(2 * i, 2), 16);
          L.kern.nachricht(Math.round(t * 1e6), parseInt(e.id, 16), e.extended, n, d);
        }
        if (L.aufnahme) aufnahmeZeile(`${(t - L.aufnahmeStart).toFixed(6)},${e.id},${e.extended ? 1 : 0},${e.dlc},${e.daten},0,${e.typ}`);
      } else if (e.art === "fehler" && L.aufnahme) {
        aufnahmeZeile(`${(t - L.aufnahmeStart).toFixed(6)},,,,${e.d},1,E`);
        if (parseInt(e.d.slice(2, 4), 16) & 0x08) L.aufnahme.luecken++;   // der Stick meldet verlorene Nachrichten
      } else if (e.art === "unlesbar") {
        verlustVermerken(t, 1);
      }
      if (L.aus.abbruchgrund) trennen("Gestoppt: " + L.aus.abbruchgrund + "\n" + HINWEIS_BUSFEHLER, "fehler", "busfehler");
    } catch (e) {
      trennen("Unerwarteter Fehler beim Mitlesen (" + e.message + ").", "fehler", "fehler");
    }
  }

  /* Nur nachsehen, welches USB-Gerät das Handy meldet. Öffnet nichts und schickt nichts. */
  async function usbSchau() {
    if (!navigator.usb) { liveMeldung("Dieser Browser kann keine USB-Geräte ansprechen. Bitte die Seite in Chrome öffnen.", "fehler"); return; }
    const beginn = performance.now();
    try {
      const g = await navigator.usb.requestDevice({ filters: [] });
      const hex = (x) => x.toString(16).toUpperCase().padStart(4, "0");
      const passt = g.vendorId === S.USB_VID && g.productId === S.USB_PID;
      liveMeldung("Das Handy sieht: " + [g.manufacturerName, g.productName].filter(Boolean).join(" ") +
        " (USB-Kennung " + hex(g.vendorId) + ":" + hex(g.productId) + ").\n" +
        (passt ? "Das ist der CAN-Stick. „CAN-Stick verbinden“ sollte gehen."
               : "Das ist nicht die Kennung des CAN-Sticks (16D0:117E). Bitte ein Bildschirmfoto an Claude."), passt ? "gut" : "fehler");
    } catch (e) {
      if (performance.now() - beginn < 700) {
        liveMeldung(BROWSER.chrome ? "Es kam keine Liste: Das Handy meldet gar kein USB-Gerät. Adapter und Stick ab- und wieder anstecken."
                                   : "Es kam keine Liste. Bitte die Seite in der App Chrome öffnen.", "fehler");
      } else liveMeldung("Kein Gerät gewählt.");
    }
  }

  /* Lücken: Der Stick meldet verlorene Nachrichten, Zeilen kamen zerstückelt an, oder der COM-Port lief über. */
  function unlesbarGesamt() { return L.aus.unlesbar + (L.stick ? L.stick.unlesbar : 0); }
  function luecken() { return L.aus.verlust || unlesbarGesamt() > 0 || !!(L.stick && L.stick.weg.verlust); }

  function liveTakt() {
    const jetzt = performance.now();
    const t = (jetzt - L.t0) / 1000;
    zeichne(L.kern.bild(Math.round(t * 1e6)));
    if (t >= L.naechsteZaehlung) {
      L.rate = L.aus.frames - L.letzteFrames;
      L.letzteFrames = L.aus.frames;
      L.naechsteZaehlung = Math.floor(t) + 1;
      text("z-rate", ganzzahl.format(L.rate));
      text("z-ids", String(L.aus.ids.size));
      text("z-fehler", String(L.aus.fehlerberichte));
      text("z-unlesbar", String(unlesbarGesamt()));
      text("z-bus", (S.BUS_STATUS[L.aus.letzterStatus] || "–") + (luecken() ? ", Lücken" : ""));
      // Lücken, die nicht als Zeile durchkommen (überlange Zeile, Überlauf am COM-Port), in der Aufnahme vermerken
      const u = L.stick ? L.stick.unlesbar : 0;
      if (u > L.unlesbarStick) { verlustVermerken(t, u - L.unlesbarStick); L.unlesbarStick = u; }
      if (L.stick && L.stick.weg.verlust && !L.wegVerlust) { verlustVermerken(t, 0); L.wegVerlust = true; }
      if (L.aufnahme) {
        aufnahmeMeldung("Aufnahme läuft seit " + zeitText(t - L.aufnahmeStart) + ", " + komma(L.aufnahme.bytes / 1048576, 1) +
          " MB von 100 MB" + (L.aufnahme.luecken ? ", " + L.aufnahme.luecken + "× Lücken" : "") +
          (L.aufnahme.sicherung ? "" : ". Achtung: Zwischensicherung klappt nicht."), L.aufnahme.sicherung ? "" : "fehler");
      }
    }
    // Zeile oben rechts, auch im Vollbild zu sehen: Aufnahme, Lücken und besondere Meldungen
    const l = luecken();
    let h = L.aufnahme ? "AUFNAHME " + zeitText(t - L.aufnahmeStart) : "LIVE · NUR ZUHÖREN";
    if (L.bildMeldung && jetzt < L.bildMeldung.bis) h = L.bildMeldung.text;
    if (l) h += " · LÜCKEN";
    hinweis(h, l || (L.bildMeldung && jetzt < L.bildMeldung.bis) ? "warnung" : L.aufnahme ? "an" : "");
  }

  /* ---------- Aufnahme abspielen ---------- */
  const W = { t: [], id: null, dlc: null, daten: null, n: 0, dauer: 0, kern: new Kern(), idx: 0, zeit: 0,
              laeuft: false, tempo: 1, letzter: 0, name: "" };

  function dateiMeldung(s, art) {
    const m = $("datei-meldung");
    m.textContent = s;
    m.className = "meldung" + (art ? " " + art : "");
  }

  /* Liest eine Aufnahme im Format von logs/ (zeit_s,id_hex,extended,dlc,daten_hex,fehler,typ).
     Behalten werden nur die Botschaften, die das Bild braucht, wie im Prüfprogramm des Displays. */
  function ladeText(inhalt, name) {
    if (inhalt.charCodeAt(0) === 0xFEFF) inhalt = inhalt.slice(1);   // unsichtbares Zeichen am Anfang (BOM)
    const zeilen = inhalt.split("\n");
    const kopf = (zeilen[0] || "").trim().toLowerCase();
    if (!kopf.startsWith("zeit_s,id_hex")) {
      let warum = "Die erste Zeile ist nicht „zeit_s,id_hex,…“.";
      if (inhalt.startsWith("PK")) warum = "Das ist eine Excel- oder Tabellen-Datei, keine CSV. Sie wurde unterwegs umgewandelt (zum Beispiel von Google Drive oder Sheets).";
      else if (kopf.includes(";")) warum = "Die Datei wurde von einem Tabellenprogramm neu gespeichert (Strichpunkte statt Kommas).";
      else if (inhalt.startsWith("%PDF")) warum = "Das ist eine PDF-Datei.";
      const anfang = inhalt.slice(0, 40).replace(/[^\x20-\x7E]/g, "·");
      throw new Error(warum + "\nBitte die Original-CSV nehmen, per Kabel in den Ordner Download kopiert." +
        "\n(Angekommen: " + ganzzahl.format(inhalt.length) + " Zeichen, Anfang „" + anfang + "“)");
    }
    const benutzt = new Set([0x0D0, 0x0D1, 0x0D4, 0x140, 0x141, 0x152, 0x282, 0x360]);
    const t = new Float64Array(zeilen.length), id = new Uint16Array(zeilen.length), dlc = new Uint8Array(zeilen.length);
    const daten = new Uint8Array(zeilen.length * 8);
    let n = 0, letzte = 0;
    for (let i = 1; i < zeilen.length; i++) {
      const f = zeilen[i].split(",");
      if (f.length < 6 || f[5].trim() !== "0" || f[1] === "") continue;
      const zeit = parseFloat(f[0]);
      if (!(zeit >= 0)) continue;
      letzte = Math.max(letzte, zeit);
      if (f[2] !== "0") continue;
      const k = parseInt(f[1], 16);
      if (!benutzt.has(k)) continue;
      const hex = f[4];
      if (hex.length % 2 || hex.length > 16 || !/^[0-9A-Fa-f]*$/.test(hex)) continue;
      t[n] = Math.round(zeit * 1e6);
      id[n] = k;
      dlc[n] = hex.length / 2;
      for (let j = 0; j < dlc[n]; j++) daten[n * 8 + j] = parseInt(hex.substr(2 * j, 2), 16);
      n++;
    }
    Object.assign(W, { t, id, dlc, daten, n, dauer: letzte, name, idx: 0, zeit: 0, kern: new Kern(), laeuft: false });
    return n;
  }

  function wiedergabeBis(zeit) {
    const ziel = Math.round(zeit * 1e6);
    if (ziel < Math.round(W.zeit * 1e6)) { W.kern = new Kern(); W.idx = 0; }
    while (W.idx < W.n && W.t[W.idx] <= ziel) {
      const i = W.idx++;
      W.kern.nachricht(W.t[i], W.id[i], false, W.dlc[i], W.daten.subarray(i * 8, i * 8 + 8));
    }
    W.zeit = zeit;
    zeichne(W.kern.bild(ziel));
    text("uhr-jetzt", zeitText(zeit));
    if (!W.ziehen) $("zeitleiste").value = String(Math.round(W.dauer ? (zeit / W.dauer) * 1000 : 0));
  }

  function spielen(an) {
    if (an && W.zeit >= W.dauer) wiedergabeBis(0);
    W.laeuft = an;
    W.letzter = performance.now();
    $("spiel").textContent = an ? "⏸ Pause" : W.zeit >= W.dauer && W.dauer > 0 ? "↺ Von vorn" : "▶ Abspielen";
    wachHalten(an);
    hinweis(an ? "WIEDERGABE" : W.n ? "WIEDERGABE · PAUSE" : "", "");
  }

  async function dateiGewaehlt(datei) {
    if (!datei) return;
    spielen(false);
    dateiMeldung("Lese " + datei.name + " …");
    $("spieler").hidden = true;
    try {
      const inhalt = await datei.text();
      const n = ladeText(inhalt, datei.name);
      dateiMeldung(datei.name + ": " + ganzzahl.format(n) + " Nachrichten für das Bild, Dauer " + zeitText(W.dauer) + " min.", n ? "gut" : "fehler");
      $("uhr-gesamt").textContent = zeitText(W.dauer);
      $("spieler").hidden = false;
      wiedergabeBis(0);
      spielen(true);
    } catch (e) {
      dateiMeldung("Die Datei " + datei.name + " (" + komma(datei.size / 1048576, 1) + " MB) ließ sich nicht lesen: " + e.message, "fehler");
    }
  }

  /* ---------- Takt ---------- */
  let modus = "live";
  function takt(jetzt) {
    if (modus === "live") {
      if (L.laeuft) liveTakt();
    } else if (W.n) {
      if (W.laeuft) {
        const dt = (jetzt - W.letzter) / 1000;
        let z = W.zeit + (dt < 2 ? dt * W.tempo : 0);
        if (z >= W.dauer) { z = W.dauer; wiedergabeBis(z); spielen(false); }
        else wiedergabeBis(z);
      }
    }
    W.letzter = jetzt;
    requestAnimationFrame(takt);
  }

  function zeigeReiter(neu) {
    if (neu === modus) return;
    if (neu === "datei" && L.stick) {
      if (!confirm("Live-Verbindung trennen und zur Wiedergabe wechseln?")) return;
      trennen("Getrennt.");
    }
    if (neu === "live") spielen(false);
    modus = neu;
    $("reiter-live").classList.toggle("aktiv", neu === "live");
    $("reiter-datei").classList.toggle("aktiv", neu === "datei");
    $("reiter-live").setAttribute("aria-selected", String(neu === "live"));
    $("reiter-datei").setAttribute("aria-selected", String(neu === "datei"));
    $("teil-live").hidden = neu !== "live";
    $("teil-datei").hidden = neu !== "datei";
    if (neu === "live") { hinweis("", ""); zeichne(new Kern().bild(0)); }
    else if (W.n) wiedergabeBis(W.zeit);
    else zeichne(new Kern().bild(0));
  }

  /* ---------- Vollbild ---------- */
  // Nur das Display zeigen. Klappt das echte Vollbild des Browsers nicht, bleibt es trotzdem beim Display allein.
  let echtesVollbild = false;
  async function vollbild(an) {
    if (an) {
      $("app").classList.add("vollbild");
      try {
        await document.documentElement.requestFullscreen({ navigationUI: "hide" });
        echtesVollbild = true;
        try { await screen.orientation.lock("landscape"); } catch (e) { /* Drehen von Hand geht auch */ }
      } catch (e) { echtesVollbild = false; }
    } else {
      $("app").classList.remove("vollbild");
      echtesVollbild = false;
      if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch (e) {} }
    }
  }
  // Zurück-Geste am Handy beendet das Vollbild: dann auch die Bedienung wieder zeigen
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && echtesVollbild) { echtesVollbild = false; $("app").classList.remove("vollbild"); }
  });

  /* ---------- Start ---------- */
  function start() {
    passeBreiteAn();
    zeichne(new Kern().bild(0));
    // Bei jeder Größenänderung (Drehen, Vollbild) die Breite anpassen und das aktuelle Bild neu zeichnen
    const neuZeichnen = () => {
      if (!passeBreiteAn()) return;
      if (modus === "live") { if (!L.laeuft) { zeichne(new Kern().bild(0)); if (L.stopGrund) text("status", L.stopGrund); } }
      else if (W.n) wiedergabeBis(W.zeit);
      else zeichne(new Kern().bild(0));
    };
    if (window.ResizeObserver) new ResizeObserver(neuZeichnen).observe($("geraet"));
    else window.addEventListener("resize", neuZeichnen);

    if (!BROWSER.chrome) {
      const h = $("browser-hinweis");
      h.querySelector("b").textContent = BROWSER.samsung ? "Das ist der Samsung-Browser, nicht Chrome." : "Das ist nicht Chrome.";
      h.querySelector("span").textContent = " Den CAN-Stick spricht diese Seite nur in Chrome zuverlässig an. Bitte die App Chrome öffnen und dort eingeben: " +
        location.host + location.pathname.replace(/index\.html$/, "");
      h.hidden = false;
    }
    $("usb-schau").addEventListener("click", usbSchau);
    $("haken-120").checked = false;     // nie von einem früheren Besuch übernehmen
    $("haken-120").addEventListener("change", knoepfe);
    // „Zurück“ im Browser kann die Seite samt gesetztem Haken wiederherstellen: dann neu bestätigen lassen
    window.addEventListener("pageshow", () => { if (!L.stick && !L.verbindet) { $("haken-120").checked = false; knoepfe(); } });
    $("verbinden").addEventListener("click", () => {
      if (!$("haken-120").checked) { liveMeldung("Bitte zuerst den Haken setzen: 120-Ω-Schalter am Stick AUS.", "fehler"); knoepfe(); return; }
      const weg = S.wegZumStick();
      if (!weg) {
        liveMeldung("Dieser Browser kann keine USB-Geräte ansprechen. Bitte die Seite in Chrome öffnen.", "fehler");
        return;
      }
      if (location.protocol !== "https:" && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
        liveMeldung("Die Seite muss über https geöffnet werden, sonst gibt Chrome den USB-Zugriff nicht frei.", "fehler");
        return;
      }
      verbindeMit(weg === "usb" ? S.verbindeUsb : S.verbindeSeriell);
    });
    $("trennen").addEventListener("click", () => trennen("Getrennt.", "", "normal"));
    let startet = false;
    $("aufnahme").addEventListener("click", async () => {
      if (!L.laeuft || startet) return;
      if (L.aufnahme) { aufnahmeBeenden(); return; }
      startet = true;
      const a = await aufnahmeNeu();
      startet = false;
      if (!L.laeuft) return;
      L.aufnahme = a;
      L.aufnahmeStart = (performance.now() - L.t0) / 1000;
      L.bildMeldung = null;
      aufnahmeMeldung("Aufnahme läuft …");
      knoepfe();
    });
    $("nochmal-speichern").addEventListener("click", async () => {
      if (!L.letzte) return;
      if (!L.letzte.teile) {
        try { L.letzte.teile = await dbTeileVon(L.letzte.name); } catch (e) { aufnahmeMeldung("Die letzte Aufnahme ist nicht mehr da.", "fehler"); return; }
      }
      speichere(L.letzte.teile, "handy_" + L.letzte.name + ".csv");
      aufnahmeMeldung("Noch einmal an Chrome übergeben: handy_" + L.letzte.name + ".csv (" + zusammenfassung(L.letzte) + ").", "gut");
    });
    restSuchen();

    $("reiter-live").addEventListener("click", () => zeigeReiter("live"));
    $("reiter-datei").addEventListener("click", () => zeigeReiter("datei"));
    $("datei").addEventListener("change", (ev) => { dateiGewaehlt(ev.target.files[0]); ev.target.value = ""; });
    $("spiel").addEventListener("click", () => spielen(!W.laeuft));
    for (const k of document.querySelectorAll(".tempo-knopf")) {
      k.addEventListener("click", () => {
        W.tempo = Number(k.dataset.tempo);
        for (const a of document.querySelectorAll(".tempo-knopf")) a.classList.toggle("aktiv", a === k);
      });
    }
    const leiste = $("zeitleiste");
    leiste.addEventListener("input", () => { W.ziehen = true; wiedergabeBis((Number(leiste.value) / 1000) * W.dauer); });
    leiste.addEventListener("change", () => { W.ziehen = false; });

    $("vollbild").addEventListener("click", () => vollbild(true));
    $("vollbild-aus").addEventListener("click", () => vollbild(false));
    window.addEventListener("beforeunload", (ev) => { if (L.aufnahme) { ev.preventDefault(); ev.returnValue = ""; } });
    // Seite wird geschlossen oder neu geladen: wenigstens versuchen, den Stick mit C zu schließen und den Rest
    // der Aufnahme in den Browser-Speicher zu schreiben (beides ohne Gewähr, der Browser kann vorher beenden)
    window.addEventListener("pagehide", () => {
      if (L.aufnahme) stueckAbschliessen(L.aufnahme);
      if (L.stick) { const s = L.stick; L.stick = null; L.laeuft = false; s.schliessen(); }
    });
    // Geht die Seite in den Hintergrund (anderes Programm, Bildschirm aus), sofort sichern, was offen ist
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && L.aufnahme) stueckAbschliessen(L.aufnahme); });

    knoepfe();
    requestAnimationFrame(takt);
  }

  // Für Prüfungen am Laptop (Konsole): Zustand, Laden aus Text, Verbinden mit nachgestelltem Stick
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    window.handy = { L, W, ladeText, wiedergabeBis, spielen, verbindeMit, trennen, zeigeReiter, dbAlle, dbTeileVon, dbLoeschen, restSuchen };
  }
  start();
})();
