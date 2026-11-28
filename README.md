# GT86 Anzeige (Handy)

Zeigt die Fahrzeugdaten eines Toyota GT86 (ZN6) im Stil eines Renn-Displays. Gedacht für Chrome auf Android.

- **Live am Auto:** Ein USB-CAN-Stick (Makerbase CANable V2.0 mit Firmware „CANable 2.5 Slcan“) hängt per
  USB-C-Adapter am Handy. Die Seite öffnet ihn **nur im Nur-Zuhören-Modus** (Befehl `OS`, vom Stick bestätigt)
  und schickt ihm ausschließlich die Befehle `V`, `C`, `MDEF`, `S6` und `OS`. Einen Befehl zum Senden von
  CAN-Nachrichten gibt es im Code nicht (siehe `slcan.js`).
- **Aufnahme abspielen:** eine CSV-Aufnahme vom Handy laden und abspielen. Die Datei verlässt das Handy nicht.

Die Rechnung (`kern.js`) entspricht dem Rechenkern des selbst gebauten Displays. Die Signaltabelle
(`signale.js`) ist aus einer eigenen, durch Mitlesen ermittelten DBC erzeugt und ohne Gewähr.

Privates Bastelprojekt. Während der Fahrt das Handy nicht bedienen.
