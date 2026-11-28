/* Erzeugt aus analysis/gt86.dbc mit handy/werkzeug/dbc_nach_js.py. Nicht von Hand ändern. */
"use strict";
const GT86_SIGNALE = {
 "208": {
  "name": "Lenkung_0D0",
  "laenge": 8,
  "signale": [
   {
    "name": "Lenkwinkel",
    "start": 0,
    "laenge": 16,
    "vorzeichen": true,
    "faktor": 0.1,
    "versatz": 0
   },
   {
    "name": "Gierrate",
    "start": 16,
    "laenge": 16,
    "vorzeichen": true,
    "faktor": 0.286479,
    "versatz": 0
   },
   {
    "name": "Querbeschleunigung",
    "start": 48,
    "laenge": 8,
    "vorzeichen": true,
    "faktor": 0.2,
    "versatz": 0
   },
   {
    "name": "Laengsbeschleunigung",
    "start": 56,
    "laenge": 8,
    "vorzeichen": true,
    "faktor": -0.1,
    "versatz": 0
   }
  ]
 },
 "209": {
  "name": "Bremse_0D1",
  "laenge": 4,
  "signale": [
   {
    "name": "Geschwindigkeit",
    "start": 0,
    "laenge": 16,
    "vorzeichen": false,
    "faktor": 0.05625,
    "versatz": 0
   },
   {
    "name": "Bremsdruck",
    "start": 16,
    "laenge": 8,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   }
  ]
 },
 "211": {
  "name": "Fahrdynamik_0D3",
  "laenge": 7,
  "signale": [
   {
    "name": "Bremse_betaetigt_0D3",
    "start": 21,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   }
  ]
 },
 "212": {
  "name": "Raeder_0D4",
  "laenge": 8,
  "signale": [
   {
    "name": "Rad_vorn_links",
    "start": 0,
    "laenge": 16,
    "vorzeichen": false,
    "faktor": 0.05625,
    "versatz": 0
   },
   {
    "name": "Rad_vorn_rechts",
    "start": 16,
    "laenge": 16,
    "vorzeichen": false,
    "faktor": 0.05625,
    "versatz": 0
   },
   {
    "name": "Rad_hinten_links",
    "start": 32,
    "laenge": 16,
    "vorzeichen": false,
    "faktor": 0.05625,
    "versatz": 0
   },
   {
    "name": "Rad_hinten_rechts",
    "start": 48,
    "laenge": 16,
    "vorzeichen": false,
    "faktor": 0.05625,
    "versatz": 0
   }
  ]
 },
 "320": {
  "name": "Motor_140",
  "laenge": 8,
  "signale": [
   {
    "name": "Gaspedal",
    "start": 0,
    "laenge": 8,
    "vorzeichen": false,
    "faktor": 0.392157,
    "versatz": 0
   },
   {
    "name": "Zaehler_140",
    "start": 8,
    "laenge": 4,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   },
   {
    "name": "Kupplung_getreten",
    "start": 15,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   },
   {
    "name": "Drehzahl",
    "start": 16,
    "laenge": 14,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   },
   {
    "name": "Gaspedal_in_Ruhe",
    "start": 30,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   }
  ]
 },
 "321": {
  "name": "Motor_141",
  "laenge": 8,
  "signale": [
   {
    "name": "Gang_roh",
    "start": 48,
    "laenge": 3,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   }
  ]
 },
 "324": {
  "name": "Motor_144",
  "laenge": 8,
  "signale": [
   {
    "name": "Bremsschalter_144",
    "start": 51,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   }
  ]
 },
 "338": {
  "name": "Karosserie_152",
  "laenge": 8,
  "signale": [
   {
    "name": "Rueckwaertsgang",
    "start": 50,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   },
   {
    "name": "Handbremse",
    "start": 51,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   },
   {
    "name": "Bremslicht",
    "start": 52,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   },
   {
    "name": "Standlicht",
    "start": 58,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   },
   {
    "name": "Abblendlicht",
    "start": 59,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   },
   {
    "name": "Fernlicht",
    "start": 60,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   }
  ]
 },
 "642": {
  "name": "Karosserie_282",
  "laenge": 8,
  "signale": [
   {
    "name": "Tank_roh",
    "start": 0,
    "laenge": 8,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   },
   {
    "name": "Aussentemperatur_A",
    "start": 24,
    "laenge": 8,
    "vorzeichen": false,
    "faktor": 0.5,
    "versatz": -40
   },
   {
    "name": "Aussentemperatur_B",
    "start": 32,
    "laenge": 8,
    "vorzeichen": false,
    "faktor": 0.5,
    "versatz": -40
   }
  ]
 },
 "644": {
  "name": "Karosserie_284",
  "laenge": 8,
  "signale": [
   {
    "name": "Kupplung_getreten_284",
    "start": 44,
    "laenge": 1,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": 0
   }
  ]
 },
 "864": {
  "name": "Motor_360",
  "laenge": 8,
  "signale": [
   {
    "name": "Oeltemperatur",
    "start": 16,
    "laenge": 8,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": -40
   },
   {
    "name": "Kuehlmitteltemperatur",
    "start": 24,
    "laenge": 8,
    "vorzeichen": false,
    "faktor": 1,
    "versatz": -40
   },
   {
    "name": "Saugrohrdruck",
    "start": 32,
    "laenge": 8,
    "vorzeichen": false,
    "faktor": 0.398,
    "versatz": 13.6
   }
  ]
 }
};
if (typeof module === "object" && module.exports) module.exports = GT86_SIGNALE;
