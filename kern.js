/* Rechenkern der Handy-Anzeige: macht aus mitgelesenen CAN-Nachrichten die Werte fürs Bild.
 *
 * Zeile für Zeile nachgebaut nach dem Rechenkern des Displays (display/firmware/lib/kern/kern.c).
 * Eine Ausnahme: Das Display zeigt seit dem 02.12.2026 die große Tempo-Zahl mit 5 % Zuschlag
 * (TEMPO_ANZEIGE_FAKTOR in einstellungen.h). Das Handy zeigt sie ohne Zuschlag, so wie das Auto sie meldet,
 * also wie „tempo_roh“ im Display. Alle anderen Werte sind gleich. Geprüft mit handy/werkzeug/pruefe_kern.js
 * gegen die Ergebnisse des C-Codes.
 *
 * Dieser Teil empfängt nur Daten, die man ihm übergibt. Er kann nichts senden.
 */
"use strict";

(function (global) {
  const SIG = typeof GT86_SIGNALE !== "undefined" ? GT86_SIGNALE : require("./signale.js");

  // Grenzen und Schwellen, wie display/firmware/lib/kern/einstellungen.h und anzeige/web/anzeige.js
  const E = Object.freeze({
    DZ_MAX: 8000, DZ_GELB: 6000, DZ_ROT: 7000, DZ_SEGMENTE: 80,
    TEMP_VON: 40, TEMP_BIS: 130, WASSER_KALT: 60, WASSER_HEISS: 105, OEL_KALT: 60, OEL_HEISS: 125,
    BREMSDRUCK_BIS: 50, AUSSEN_KEIN_WERT: 80, PFEIL_GRENZE: 45,
    HALTEZEIT_US: 500000, LUECKE_US: 1000000,
  });
  const FENSTER = 16, VERZUG = 7;
  const MARKE_KEINE = 0, MARKE_KALT = 1, MARKE_HEISS = 2;
  const STATUS_LEER = 0, STATUS_KEINE_DATEN = 1, STATUS_ZUENDUNG_AUS = 2, STATUS_MOTOR_AUS = 3;

  // Welche Botschaft liefert welche Werte (wie der switch in kern_nachricht)
  const IDS = { LENKUNG: 0x0D0, BREMSE: 0x0D1, RAEDER: 0x0D4, MOTOR140: 0x140, MOTOR141: 0x141,
                KAROSSERIE152: 0x152, KAROSSERIE282: 0x282, MOTOR360: 0x360 };
  const BENUTZT = {
    [IDS.LENKUNG]: ["Lenkwinkel", "Gierrate", "Querbeschleunigung", "Laengsbeschleunigung"],
    [IDS.BREMSE]: ["Geschwindigkeit", "Bremsdruck"],
    [IDS.RAEDER]: ["Rad_vorn_links", "Rad_vorn_rechts", "Rad_hinten_links", "Rad_hinten_rechts"],
    [IDS.MOTOR140]: ["Gaspedal", "Kupplung_getreten", "Drehzahl"],
    [IDS.MOTOR141]: ["Gang_roh"],
    [IDS.KAROSSERIE152]: ["Rueckwaertsgang", "Handbremse", "Bremslicht", "Standlicht", "Abblendlicht", "Fernlicht"],
    [IDS.KAROSSERIE282]: ["Aussentemperatur_A"],
    [IDS.MOTOR360]: ["Oeltemperatur", "Kuehlmitteltemperatur"],
  };

  // Dekodier-Tabelle: je benutzter Botschaft Länge und die gebrauchten Signale
  const TABELLE = new Map();
  for (const [idText, namen] of Object.entries(BENUTZT)) {
    const b = SIG[String(Number(idText))];
    if (!b) throw new Error("Botschaft 0x" + Number(idText).toString(16) + " fehlt in der Signaltabelle.");
    const signale = namen.map((n) => {
      const s = b.signale.find((x) => x.name === n);
      if (!s) throw new Error("Signal " + n + " fehlt in der Signaltabelle.");
      return s;
    });
    TABELLE.set(Number(idText), { laenge: b.laenge, signale });
  }

  /* Rohwert eines Signals in Intel-Bytefolge (little endian), wie der von cantools erzeugte C-Code. */
  function rohwert(d, s) {
    let roh = 0;
    for (let i = 0; i < s.laenge; i++) {
      const bit = s.start + i;
      if ((d[bit >> 3] >> (bit & 7)) & 1) roh += 2 ** i;
    }
    if (s.vorzeichen && roh >= 2 ** (s.laenge - 1)) roh -= 2 ** s.laenge;
    return roh * s.faktor + s.versatz;
  }

  // C: round() rundet bei ,5 von null weg. runde() unten entspricht Math.round im Browser (,5 nach oben).
  function cRound(x) { return x < 0 ? -Math.floor(-x + 0.5) : Math.floor(x + 0.5); }
  function runde(x) { return Math.floor(x + 0.5); }
  function grenze(x, a, b) { return x < a ? a : x > b ? b : x; }

  class Kern {
    constructor() { this.init(); }

    init() {
      this.wert = Object.create(null);
      this.zeit = Object.create(null);     // Zeitpunkt der letzten Nachricht in µs, fehlt = noch keine
      this.d_start = 0; this.d_letzte = null; this.d_n = 0;
      this.d_v = new Float64Array(FENSTER); this.d_lenk = new Float64Array(FENSTER);
      this.d_gier = new Float64Array(FENSTER); this.d_quer = new Float64Array(FENSTER);
      this.d_wert = 0; this.d_ruhig = 0;
      this.nachrichten = 0; this.bekannte = 0;
    }

    setze(name, t, v) { this.wert[name] = v; this.zeit[name] = t; }

    /* Driftwinkel (Schwimmwinkel) schätzen, bei jeder Rad-Botschaft 0x0D4. Wie drift() in kern.c. */
    drift(t) {
      if (this.d_letzte === null || t - this.d_letzte > E.LUECKE_US) {
        this.d_n = 0; this.d_start = t; this.d_wert = 0; this.d_ruhig = 0;
        this.d_v.fill(0); this.d_lenk.fill(0); this.d_gier.fill(0); this.d_quer.fill(0);
      }
      this.d_letzte = t;
      if (this.zeit.Lenkwinkel === undefined) return;   // noch keine Botschaft 0x0D0

      const n = this.d_n, i = n % FENSTER;
      this.d_v[i] = (this.wert.Rad_vorn_links + this.wert.Rad_vorn_rechts) / 2 / 3.6;
      this.d_lenk[i] = this.wert.Lenkwinkel;
      this.d_gier[i] = this.wert.Gierrate;
      this.d_quer[i] = this.wert.Querbeschleunigung;
      this.d_n = n + 1;
      if (n < VERZUG) return;

      const m = n - VERZUG;
      let gier = 0, quer = 0;
      for (let j = -2; j <= 2; j++) if (m + j >= 0) gier += this.d_gier[(m + j) % FENSTER];
      gier /= 5;
      for (let j = -VERZUG; j <= VERZUG; j++) if (m + j >= 0) quer += this.d_quer[(m + j) % FENSTER];
      quer /= 15;

      let dt = 0.02;
      if (n >= 50) {
        dt = (t - this.d_start) / 1e6 / n;
        if (dt < 0.015) dt = 0.015;
        if (dt > 0.03) dt = 0.03;
      }

      if (m > 0) {
        const v = this.d_v[m % FENSTER];
        const lenk = this.d_lenk[m % FENSTER];
        const gierRad = gier * Math.PI / 180.0;
        if (v < 3.0) {
          this.d_wert = 0; this.d_ruhig = 0;
        } else {
          const gerade = Math.abs(gierRad) < 2.0 * Math.PI / 180.0 && Math.abs(lenk) < 10 && Math.abs(quer) < 0.5;
          this.d_ruhig = gerade ? this.d_ruhig + 1 : 0;
          if (this.d_ruhig * dt >= 0.5) {
            this.d_wert = 0;
          } else {
            this.d_wert += (quer / v - gierRad) * dt;
            this.d_wert *= 1.0 - dt / 12.0;
          }
        }
      }
      this.setze("Driftwinkel", t, cRound(this.d_wert * 180.0 / Math.PI * 10.0) / 10.0);
    }

    /* Eine mitgelesene Nachricht übergeben. t: Empfangszeit in µs. daten: Bytes (Array oder Uint8Array). */
    nachricht(t, id, extended, dlc, daten) {
      this.nachrichten++;
      if (extended) return;
      const b = TABELLE.get(id);
      if (!b || dlc !== b.laenge) return;
      for (const s of b.signale) this.setze(s.name, t, rohwert(daten, s));
      if (id === IDS.RAEDER) {
        this.setze("Tempo_vorn", t, (this.wert.Rad_vorn_links + this.wert.Rad_vorn_rechts) / 2);
        this.drift(t);
      }
      this.bekannte++;
    }

    /* Aktueller Wert oder null, wenn es keinen frischen gibt. */
    lies(name, jetzt) {
      const z = this.zeit[name];
      if (z === undefined || jetzt - z >= E.HALTEZEIT_US) return null;
      return this.wert[name];
    }

    an(name, jetzt) { return this.lies(name, jetzt) === 1; }

    /* Alles fürs Bild, wie kern_bild() in kern.c. */
    bild(jetzt) {
      const b = {};
      let w;
      w = this.lies("Drehzahl", jetzt);
      b.dz_da = w !== null; b.dz = b.dz_da ? runde(w) : 0;
      b.dz_segmente = b.dz_da ? grenze(runde(w / 100.0), 0, E.DZ_SEGMENTE) : 0;

      w = this.lies("Tempo_vorn", jetzt);
      if (w === null) w = this.lies("Geschwindigkeit", jetzt);
      b.tempo_da = w !== null; b.tempo = b.tempo_da ? runde(w) : 0;

      b.gang = "-";
      if (this.an("Rueckwaertsgang", jetzt)) b.gang = "R";
      else if ((w = this.lies("Gang_roh", jetzt)) !== null) {
        if (w >= 1 && w <= 6) b.gang = String(w | 0);
        else if (w === 7) b.gang = "N";
      }

      const temp = (v, kalt, heiss, praefix) => {
        b[praefix + "_da"] = v !== null;
        b[praefix] = v === null ? 0 : runde(v);
        b[praefix + "_anteil"] = v === null ? 0 : grenze((v - E.TEMP_VON) / (E.TEMP_BIS - E.TEMP_VON), 0, 1);
        b[praefix + "_marke"] = v === null ? MARKE_KEINE : v < kalt ? MARKE_KALT : v >= heiss ? MARKE_HEISS : MARKE_KEINE;
      };
      temp(this.lies("Kuehlmitteltemperatur", jetzt), E.WASSER_KALT, E.WASSER_HEISS, "wasser");
      temp(this.lies("Oeltemperatur", jetzt), E.OEL_KALT, E.OEL_HEISS, "oel");
      w = this.lies("Aussentemperatur_A", jetzt);
      b.aussen_da = w !== null && !(w > E.AUSSEN_KEIN_WERT);
      b.aussen = b.aussen_da ? cRound(w * 10.0) / 10.0 : 0;

      b.rad_da = []; b.rad = [];
      for (const n of ["Rad_vorn_links", "Rad_vorn_rechts", "Rad_hinten_links", "Rad_hinten_rechts"]) {
        w = this.lies(n, jetzt);
        b.rad_da.push(w !== null); b.rad.push(w === null ? 0 : runde(w));
      }

      w = this.lies("Driftwinkel", jetzt);
      b.drift_da = w !== null;
      b.drift_betrag = b.drift_da ? runde(Math.abs(w)) : 0;
      b.pfeil_grad = b.drift_da ? grenze(-w, -E.PFEIL_GRENZE, E.PFEIL_GRENZE) : 0;

      w = this.lies("Gaspedal", jetzt);
      b.gas_da = w !== null; b.gas = b.gas_da ? runde(w) : 0; b.gas_anteil = b.gas_da ? grenze(w / 100.0, 0, 1) : 0;
      w = this.lies("Bremsdruck", jetzt);
      b.druck_da = w !== null; b.druck = b.druck_da ? runde(w) : 0;
      b.druck_anteil = b.druck_da ? grenze(w / E.BREMSDRUCK_BIS, 0, 1) : 0;

      b.licht = this.an("Abblendlicht", jetzt) || this.an("Standlicht", jetzt);
      b.fernlicht = this.an("Fernlicht", jetzt);
      b.handbremse = this.an("Handbremse", jetzt);
      b.bremse = this.an("Bremslicht", jetzt);
      b.kupplung = this.an("Kupplung_getreten", jetzt);

      if (!b.dz_da) b.status = this.lies("Handbremse", jetzt) !== null ? STATUS_ZUENDUNG_AUS : STATUS_KEINE_DATEN;
      else if (b.dz === 0) b.status = STATUS_MOTOR_AUS;
      else b.status = STATUS_LEER;
      return b;
    }
  }

  const api = { Kern, E, STATUS: { LEER: STATUS_LEER, KEINE_DATEN: STATUS_KEINE_DATEN, ZUENDUNG_AUS: STATUS_ZUENDUNG_AUS, MOTOR_AUS: STATUS_MOTOR_AUS },
                MARKE: { KEINE: MARKE_KEINE, KALT: MARKE_KALT, HEISS: MARKE_HEISS } };
  if (typeof module === "object" && module.exports) module.exports = api;
  else global.GT86Kern = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
