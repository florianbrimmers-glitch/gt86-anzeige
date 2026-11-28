/* Verbindung zum CAN-Stick (Makerbase CANable V2.0 mit Firmware "CANable 2.5 Slcan") – NUR ZUHÖREN.
 *
 * Nachbau von capture.py (Projektordner gt86-can), gleiche Regeln aus CLAUDE.md:
 *   * An den Stick gehen nur die fünf Befehle aus ERLAUBTE_BEFEHLE: V, C, MDEF, S6, OS.
 *     Die Prüfung sitzt zweimal: in sende() und noch einmal direkt vor dem Schreiben auf USB.
 *   * Vor dem Öffnen muss die Firmware auf V mit "Slcan" und "STM32G431" antworten.
 *   * Der Kanal wird nur mit OS (Nur-Zuhören) geöffnet. Danach muss der Stick selbst
 *     "Operation Mode: Monitoring" melden, sonst wird sofort wieder geschlossen (C).
 *   * Es gibt hier keinen Code, der CAN-Nachrichten sendet.
 *
 * Wege zum Stick:
 *   * Android (Chrome): WebUSB. Der Stick ist ein serielles USB-Gerät (CDC-ACM, unter Windows "usbser").
 *   * Laptop (Chrome/Edge): Web Serial, derselbe COM-Port, den capture.py benutzt.
 */
"use strict";

(function (global) {
  const USB_VID = 0x16D0, USB_PID = 0x117E;

  // --- Die einzigen Befehle, die diese Seite je an den Stick schickt (wie in capture.py) ---------------
  const ERLAUBTE_BEFEHLE = Object.freeze(["V", "C", "MDEF", "S6", "OS"]);
  const ERLAUBTE_BYTES = Object.freeze(ERLAUBTE_BEFEHLE.map((b) => b + "\r"));
  const MONITORING = "Operation Mode: Monitoring";   // so meldet der Stick den Nur-Zuhören-Modus (siehe logs/*_adapter.log)

  const FD_LAENGEN = [0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 20, 24, 32, 48, 64];
  const HEX = /^[0-9A-Fa-f]*$/;
  const BUS_STATUS = { 0: "aktiv", 1: "Warnstufe", 2: "passiv", 3: "Bus Off" };
  const PROTOKOLLFEHLER = { 0: "keiner", 1: "Bit-Stuffing", 2: "Rahmenformat", 3: "kein ACK",
    4: "rezessives Bit", 5: "dominantes Bit", 6: "CRC" };
  const RUECKMELDUNG = {
    "1": "Befehl unbekannt", "2": "Parameter ungültig", "3": "Adapter muss offen sein",
    "4": "Adapter muss geschlossen sein", "5": "Fehler im Chip-Treiber",
    "6": "vom Board nicht unterstützt", "7": "Sendepuffer voll", "8": "Bus Off",
    "9": "Senden im Nur-Zuhören-Modus nicht möglich", ":": "Bitrate nicht gesetzt",
    ";": "Option Bytes nicht schreibbar", "<": "USB neu einstecken nötig",
    "=": "Parameter außerhalb des Bereichs",
  };
  const HINWEIS_FEHLER = "Mögliche Ursachen: einer der beiden 120-Ω-Schalter ist AN, H und L sind vertauscht, " +
    "GND fehlt oder die Bitrate passt nicht. Bitte prüfen, bevor es weitergeht.";

  class Abbruch extends Error {}

  function textAus(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  /* Letzte Sperre vor dem USB: lässt nur genau die erlaubten Befehle durch. Geschrieben wird nicht das
     übergebene Objekt, sondern eine frische Kopie des erlaubten Befehls. */
  function gesichert(rohSchreiben) {
    return async function schreibe(bytes) {
      if (!(bytes instanceof Uint8Array)) throw new Error("Gesperrt: nur Bytes (Uint8Array) erlaubt.");
      const text = textAus(bytes);
      const i = ERLAUBTE_BYTES.indexOf(text);
      if (i < 0) throw new Error("Gesperrt: " + JSON.stringify(text) + " ist kein erlaubter Befehl.");
      const erlaubt = ERLAUBTE_BYTES[i];
      const kopie = new Uint8Array(erlaubt.length);
      for (let j = 0; j < erlaubt.length; j++) kopie[j] = erlaubt.charCodeAt(j);
      await rohSchreiben(kopie);
    };
  }
  const PUFFER_GRENZE = 4096;   // eine Zeile ohne Zeilenende, die länger ist, wird verworfen

  function warte(ms) { return new Promise((r) => setTimeout(r, ms)); }

  /* ---------- Wege zum Stick ---------- */

  /* Android: WebUSB. Gibt {art, name, schreibe, lies(beiDaten), schliesse} zurück. */
  async function verbindeUsb(beiGetrennt) {
    const geraet = await navigator.usb.requestDevice({ filters: [{ vendorId: USB_VID, productId: USB_PID }] });
    await geraet.open();
    if (geraet.configuration === null) await geraet.selectConfiguration(1);
    let steuer = null, daten = null, ein = null, aus = null;
    for (const i of geraet.configuration.interfaces) {
      const alt = i.alternate || i.alternates[0];
      if (alt.interfaceClass === 2 && steuer === null) steuer = i.interfaceNumber;
      if (alt.interfaceClass === 10 && daten === null) {
        for (const ep of alt.endpoints) {
          if (ep.type === "bulk" && ep.direction === "in") ein = ep.endpointNumber;
          if (ep.type === "bulk" && ep.direction === "out") aus = ep.endpointNumber;
        }
        if (ein !== null && aus !== null) daten = i.interfaceNumber;
      }
    }
    if (daten === null) {
      await geraet.close().catch(() => {});
      throw new Abbruch("Der Stick meldet sich nicht als serielles USB-Gerät. Es wurde nichts geöffnet.");
    }
    try {
      if (steuer !== null) await geraet.claimInterface(steuer);
      await geraet.claimInterface(daten);
    } catch (e) {
      await geraet.close().catch(() => {});
      throw new Abbruch("Der Stick ließ sich nicht übernehmen (" + e.message + "). Ist er noch in einer anderen App offen? Es wurde nichts geöffnet.");
    }
    // Einstellungen der seriellen Leitung wie bei einem COM-Port am Laptop (115200 Baud, 8N1, DTR und RTS an,
    // so wie pyserial in capture.py). Das betrifft nur die USB-Verbindung zum Stick, nicht den CAN-Bus.
    if (steuer !== null) {
      try {
        await geraet.controlTransferOut({ requestType: "class", recipient: "interface", request: 0x20, value: 0, index: steuer },
          new Uint8Array([0x00, 0xC2, 0x01, 0x00, 0, 0, 8]));
        await geraet.controlTransferOut({ requestType: "class", recipient: "interface", request: 0x22, value: 0x03, index: steuer });
      } catch (e) { /* manche Geräte lehnen das ab, für den Stick ohne Bedeutung */ }
    }
    let offen = true;
    const beiTrennung = (ev) => { if (ev.device === geraet) { offen = false; if (beiGetrennt) beiGetrennt(); } };
    navigator.usb.addEventListener("disconnect", beiTrennung);
    return {
      art: "USB",
      name: (geraet.productName || "CAN-Stick") + (geraet.serialNumber ? " " + geraet.serialNumber : ""),
      schreibe: gesichert(async (bytes) => {
        const r = await geraet.transferOut(aus, bytes);
        if (r.status !== "ok") throw new Error("USB-Schreiben: " + r.status);
      }),
      async lies(beiDaten) {
        while (offen) {
          let r;
          try { r = await geraet.transferIn(ein, 4096); } catch (e) { if (offen) throw e; return; }
          if (r.status === "stall") { await geraet.clearHalt("in", ein); continue; }
          if (r.data && r.data.byteLength) beiDaten(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength));
        }
      },
      async schliesse() {
        offen = false;
        navigator.usb.removeEventListener("disconnect", beiTrennung);
        try { await geraet.releaseInterface(daten); } catch (e) {}
        try { if (steuer !== null) await geraet.releaseInterface(steuer); } catch (e) {}
        try { await geraet.close(); } catch (e) {}
      },
    };
  }

  /* Laptop: Web Serial (COM-Port). */
  async function verbindeSeriell(beiGetrennt) {
    const port = await navigator.serial.requestPort({ filters: [{ usbVendorId: USB_VID, usbProductId: USB_PID }] });
    await port.open({ baudRate: 115200, bufferSize: 65536 });
    try { await port.setSignals({ dataTerminalReady: true, requestToSend: true }); } catch (e) {}
    let offen = true, leser = null;
    const beiTrennung = () => { offen = false; if (beiGetrennt) beiGetrennt(); };
    port.addEventListener("disconnect", beiTrennung);
    // Diese Fehler beenden nur den aktuellen Lesestrom, danach geht es mit einem neuen weiter (Daten fehlen dann).
    const NICHT_SCHLIMM = ["BufferOverrunError", "BreakError", "FramingError", "ParityError"];
    const weg = {
      art: "COM-Port",
      name: "CAN-Stick",
      verlust: false,
      schreibe: gesichert(async (bytes) => {
        const w = port.writable.getWriter();
        try { await w.write(bytes); } finally { w.releaseLock(); }
      }),
      async lies(beiDaten) {
        while (offen && port.readable) {
          leser = port.readable.getReader();
          try {
            for (;;) {
              const { value, done } = await leser.read();
              if (done) return;
              if (value && value.length) beiDaten(value);
            }
          } catch (e) {
            if (!offen) return;
            if (NICHT_SCHLIMM.includes(e.name)) { weg.verlust = true; continue; }
            throw e;
          } finally { if (leser) { leser.releaseLock(); leser = null; } }
        }
      },
      async schliesse() {
        offen = false;
        port.removeEventListener("disconnect", beiTrennung);
        try { if (leser) await leser.cancel(); } catch (e) {}
        try { await port.close(); } catch (e) {}
      },
    };
    return weg;
  }

  function wegZumStick() {
    const android = /Android/i.test(navigator.userAgent);
    if (!android && navigator.serial) return "seriell";
    if (navigator.usb) return "usb";
    if (navigator.serial) return "seriell";
    return null;
  }

  /* ---------- Protokoll ---------- */

  class Stick {
    /* weg: Objekt aus verbindeUsb/verbindeSeriell (oder ein nachgestellter Stick zum Prüfen). */
    constructor(weg, uhr) {
      this.weg = weg;
      this.uhr = uhr || (() => performance.now());
      this.puffer = "";
      this.zeilen = [];            // {z: Text ohne CR, t: ms}
      this.mitschnitt = null;      // Rückruf für den laufenden Mitschnitt
      this.gesendet = [];          // Protokoll aller gesendeten Befehle (zum Prüfen)
      this.geschlossen = false;
      this.lesefehler = null;
      this.unlesbar = 0;           // verworfene überlange Zeilen
      this.weg.lies((bytes) => this.empfang(bytes)).catch((e) => { this.lesefehler = e; if (this.beiFehler) this.beiFehler(e); });
    }

    async sende(befehl) {
      if (!ERLAUBTE_BEFEHLE.includes(befehl)) throw new Error("Befehl " + JSON.stringify(befehl) + " ist nicht erlaubt.");
      this.gesendet.push(befehl);
      const b = new Uint8Array(befehl.length + 1);
      for (let i = 0; i < befehl.length; i++) b[i] = befehl.charCodeAt(i);
      b[befehl.length] = 13;
      await this.weg.schreibe(b);
    }

    empfang(bytes) {
      const t = this.uhr();
      this.puffer += textAus(bytes);
      const teile = this.puffer.split("\r");
      this.puffer = teile.pop();
      if (this.puffer.length > PUFFER_GRENZE) { this.puffer = ""; this.unlesbar++; }
      for (const z of teile) {
        if (this.mitschnitt) this.mitschnitt(z, t);
        else this.zeilen.push({ z, t });
      }
    }

    nimm() { const z = this.zeilen; this.zeilen = []; return z; }
    leeren() { this.zeilen = []; this.puffer = ""; }

    async warteAufOk(befehl, meldungen, altOk) {
      const ende = this.uhr() + 1500;
      while (this.uhr() < ende) {
        if (this.puffer.includes("\x07")) throw new Abbruch("Der Stick hat " + befehl + " abgelehnt (Fehlerzeichen).");
        const zeilen = this.nimm();
        for (let i = 0; i < zeilen.length; i++) {
          const z = zeilen[i].z;
          if (z.includes("\x07")) throw new Abbruch("Der Stick hat " + befehl + " abgelehnt (Fehlerzeichen).");
          if (z.startsWith(">")) meldungen.push(z.slice(1));
          else if (z === "#" || (altOk && z === "")) {
            this.zeilen = zeilen.slice(i + 1).concat(this.zeilen);   // was danach kam, bleibt liegen
            return;
          } else if (z.startsWith("#")) {
            const code = z.slice(1);
            throw new Abbruch("Der Stick hat " + befehl + " abgelehnt: " + (RUECKMELDUNG[code] || "Code " + code) + ".");
          }
        }
        if (this.lesefehler) throw new Abbruch("Verbindung zum Stick unterbrochen.");
        await warte(10);
      }
      throw new Abbruch("Keine Bestätigung auf " + befehl + " erhalten.");
    }

    /* Prüft die Firmware und öffnet im Nur-Zuhören-Modus. Wie oeffne_nur_zuhoeren() in capture.py. */
    async oeffneNurZuhoeren(schritt) {
      const melde = schritt || (() => {});
      // 1. Antwortet die erwartete Firmware?
      this.leeren();
      await this.sende("V");
      let kennung = null;
      const ende = this.uhr() + 2000;
      while (kennung === null && this.uhr() < ende) {
        for (const { z } of this.nimm()) if (z.startsWith("+")) { kennung = z.slice(1); break; }
        if (kennung === null) await warte(10);
      }
      if (kennung === null) throw new Abbruch("Der Stick antwortet nicht auf die Versionsabfrage. Es wurde nichts geöffnet.");
      if (!kennung.includes("Slcan:") || !kennung.includes("STM32G431")) {
        throw new Abbruch("Unerwartete Firmware: " + JSON.stringify(kennung) + ". Es wurde nichts geöffnet.");
      }
      melde("firmware", kennung);

      // 2. Schließen. Setzt Bitrate und alle Modi zurück; die Firmware antwortet darauf nie.
      await this.sende("C");
      await warte(200);
      this.leeren();

      const meldungen = [];
      try {
        // 3. Rückmeldungen einschalten, Bitrate setzen
        await this.sende("MDEF");
        await this.warteAufOk("MDEF", meldungen, true);
        await this.sende("S6");
        await this.warteAufOk("S6", meldungen, false);
        // 4. Im Nur-Zuhören-Modus öffnen
        await this.sende("OS");
        await this.warteAufOk("OS", meldungen, false);
        // 5. Der Stick muss den Modus selbst bestätigen, mit genau diesem Wortlaut
        const bestaetigt = () => meldungen.some((m) => m.trim() === MONITORING);
        const bis = this.uhr() + 1500;
        while (!bestaetigt() && this.uhr() < bis) {
          for (const { z } of this.nimm()) if (z.startsWith(">")) meldungen.push(z.slice(1));
          if (!bestaetigt()) await warte(10);
        }
        if (!bestaetigt()) {
          throw new Abbruch("Der Stick hat den Nur-Zuhören-Modus nicht bestätigt. Meldungen: " + JSON.stringify(meldungen));
        }
      } catch (e) {
        try { await this.sende("C"); } catch (e2) {}
        throw e;
      }
      melde("zuhoeren", meldungen.find((m) => m.trim() === MONITORING).trim());
      return { kennung, meldungen };
    }

    /* Ab jetzt jede Zeile an beiZeile(zeile, t_ms). Zeilen, die schon da sind, zuerst. */
    starteMitschnitt(beiZeile) {
      for (const { z, t } of this.nimm()) beiZeile(z, t);
      this.mitschnitt = beiZeile;
    }

    /* Schickt C und gibt die Verbindung frei. Liefert true, wenn C beim Stick angekommen ist
       (false z. B. wenn er schon abgezogen war). */
    async schliessen() {
      if (this.geschlossen) return this.cGesendet;
      this.geschlossen = true;
      this.mitschnitt = null;
      this.cGesendet = false;
      try { await this.sende("C"); this.cGesendet = true; } catch (e) {}
      await this.weg.schliesse();
      return this.cGesendet;
    }
  }

  /* Zerlegt eine Empfangszeile wie parse_frame() in capture.py. Rückgabe {typ, id, dlc, daten} oder null. */
  function zerlegeNachricht(z) {
    const typ = z[0];
    const idLaenge = "TRDB".includes(typ) ? 8 : 3;
    if (z.length < idLaenge + 2 || !HEX.test(z.slice(1, idLaenge + 2))) return null;
    const id = z.slice(1, idLaenge + 1).toUpperCase();
    if (idLaenge === 3 && parseInt(id, 16) > 0x7FF) return null;
    const dlc = parseInt(z[idLaenge + 1], 16);
    let n;
    if ("tT".includes(typ)) { if (dlc > 8) return null; n = dlc; }
    else if ("rR".includes(typ)) n = 0;
    else n = FD_LAENGEN[dlc];
    const daten = z.slice(idLaenge + 2, idLaenge + 2 + 2 * n);
    if (daten.length !== 2 * n || !HEX.test(daten)) return null;
    return { typ, id, dlc, daten: daten.toUpperCase() };
  }

  /* Wertet den laufenden Mitschnitt aus wie die Hauptschleife von capture.py (Zählen, Busfehler, Abbruch). */
  class Auswertung {
    constructor() {
      this.frames = 0; this.ids = new Set(); this.fehlerberichte = 0; this.protokollfehler = 0;
      this.unlesbar = 0; this.verlust = false; this.letzterStatus = 0; this.fehlerzeiten = [];
      this.abbruchgrund = null; this.meldungen = [];
    }
    /* Gibt {art: "nachricht"|"fehler"|"meldung"|"unbekannt", ...} zurück. t in Sekunden. */
    zeile(z, t) {
      if (!z) return null;
      const kopf = z[0];
      let e;
      if ("tTrRdDbB".includes(kopf)) {
        const f = zerlegeNachricht(z);
        if (!f) { this.unlesbar++; e = { art: "unlesbar", z }; }
        else {
          this.frames++;
          this.ids.add(("TRDB".includes(f.typ) ? "x" : "") + f.id);
          e = { art: "nachricht", ...f, extended: "TRDB".includes(f.typ) };
        }
      } else if (kopf === "E" && z.length === 9 && HEX.test(z.slice(1))) {
        const d = z.slice(1).toUpperCase();
        const status = parseInt(d[0], 16), letzter = parseInt(d[1], 16), flags = parseInt(d.slice(2, 4), 16);
        this.fehlerberichte++;
        if (letzter !== 0) { this.protokollfehler++; this.fehlerzeiten.push(t); }
        this.letzterStatus = status;
        this.verlust = this.verlust || !!(flags & 0x08);
        e = { art: "fehler", d, status, text: "Bus " + (BUS_STATUS[status] ?? status) + ", letzter Fehler " + (PROTOKOLLFEHLER[letzter] ?? letzter) };
      } else if (kopf === ">") {
        this.meldungen.push(z.slice(1));
        e = { art: "meldung", text: z.slice(1) };
      } else {
        e = { art: "unbekannt", z };
      }
      // Abbruch nur, wenn sich Busfehler häufen (ein einzelner "passiv" kommt beim Einschlafen des Busses)
      while (this.fehlerzeiten.length && this.fehlerzeiten[0] < t - 5.0) this.fehlerzeiten.shift();
      if (this.fehlerzeiten.length >= 10) this.abbruchgrund = this.fehlerzeiten.length + " Busfehler innerhalb von 5 Sekunden.";
      if (this.protokollfehler >= 30 && this.frames < 10 * this.protokollfehler) {
        this.abbruchgrund = "Sehr viele Busfehler (" + this.protokollfehler + ") bei nur " + this.frames + " Nachrichten.";
      }
      return e;
    }
  }

  const api = { USB_VID, USB_PID, ERLAUBTE_BEFEHLE, HINWEIS_FEHLER, BUS_STATUS, Abbruch, Stick, Auswertung,
                zerlegeNachricht, verbindeUsb, verbindeSeriell, wegZumStick, gesichert };
  if (typeof module === "object" && module.exports) module.exports = api;
  else global.GT86Slcan = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
