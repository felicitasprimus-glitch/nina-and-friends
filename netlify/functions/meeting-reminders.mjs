// netlify/functions/meeting-reminders.mjs
//
// Geplante Funktion: schickt automatisch Push-Erinnerungen zu den
// Monatsmeetings. Laeuft stuendlich und prueft, ob ein Termin ansteht.
//
// Wann erinnert wird, stellt der Admin-Bereich unter "Termine" ein.
// Solange dort nichts gesetzt ist, gilt die alte Vorgabe:
//   - 1 Tag vorher um 18:00 Uhr  -> "Morgen ist Meeting"
//   - 1 Stunde vor Beginn        -> "Gleich geht es los"
// Die Funktion laeuft stuendlich, Erinnerungen gehen zur vollen Stunde raus.
//
// Speicher: Netlify Blobs. Benoetigte Environment-Variablen:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (z.B. mailto:...)

import webpush from "web-push";
import { getStore } from "@netlify/blobs";

// Fallback, solange im Admin keine Termine gepflegt sind
const MEETINGS_FALLBACK = [
  "2026-01-28", "2026-02-26", "2026-03-30", "2026-04-29", "2026-05-28",
  "2026-06-29", "2026-07-29", "2026-09-28", "2026-10-29", "2026-11-26",
];

// Die im Admin angelegten Termine lesen
async function termineLaden() {
  try {
    const ts = getStore({ name: "nina-termine", consistency: "strong" });
    const { blobs } = await ts.list();
    const alle = (
      await Promise.all(blobs.map((b) => ts.get(b.key, { type: "json" })))
    ).filter(Boolean);
    const gepflegt = alle.filter((t) => t && t.datum && t.erinnern !== false);
    if (gepflegt.length > 0) return gepflegt;
  } catch {
    // nicht erreichbar - dann die feste Liste nehmen
  }
  return MEETINGS_FALLBACK.map((d) => ({
    titel: "Team-Meeting",
    datum: d,
    uhrzeit: "20:00",
  }));
}

// Standard, solange im Admin nichts eingestellt ist
const REGELN_STANDARD = [
  { art: "tage", wert: 1, stunde: 18 },
  { art: "stunden", wert: 1 },
];

// Die im Admin eingestellten Erinnerungs-Zeitpunkte lesen
async function regelnLaden() {
  try {
    const es = getStore({ name: "nina-erinnerungen", consistency: "strong" });
    const liste = await es.get("regeln", { type: "json" });
    if (Array.isArray(liste)) return liste;
  } catch {
    // nicht erreichbar - dann die Vorgabe nehmen
  }
  return REGELN_STANDARD;
}

function berlinNow() {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date()).map((p) => [p.type, p.value]));
  let hour = parseInt(parts.hour, 10);
  if (hour === 24) hour = 0;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour };
}

// n Tage vor einem Datum ("2026-11-26" minus 2 Tage)
function tageVorher(dateStr, n) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

// Tag und Stunde, an dem eine Regel faellig wird
function faelligAm(termin, regel) {
  const start = String(termin.uhrzeit || "20:00");
  const startStunde = parseInt(start.slice(0, 2), 10) || 0;

  if (regel.art === "stunden") {
    // Rueckwaerts rechnen, ggf. ueber Mitternacht hinaus
    let stunde = startStunde - (Number(regel.wert) || 0);
    let tage = 0;
    while (stunde < 0) {
      stunde += 24;
      tage += 1;
    }
    return { date: tageVorher(termin.datum, tage), hour: stunde };
  }

  return {
    date: tageVorher(termin.datum, Number(regel.wert) || 1),
    hour: Number(regel.stunde) || 0,
  };
}

// Text der Benachrichtigung zu einer Regel
function textFuer(termin, regel) {
  const start = String(termin.uhrzeit || "20:00");
  const was = termin.titel || "Team-Meeting";
  const n = Number(regel.wert) || 1;

  if (regel.art === "stunden") {
    if (n === 1) {
      return {
        title: "Gleich geht\u2019s los",
        body: "In einer Stunde startet " + was + " um " + start + " Uhr.",
      };
    }
    return {
      title: was,
      body: "In " + n + " Stunden geht es los \u2013 um " + start + " Uhr.",
    };
  }

  if (n === 1) {
    return {
      title: was + " morgen",
      body: "Morgen um " + start + " Uhr treffen wir uns \u2013 sei dabei!",
    };
  }

  // Datum als "26.11." fuer die laengere Vorlaufzeit
  const teile = String(termin.datum).split("-");
  const tagMonat = teile.length === 3 ? teile[2] + "." + teile[1] + "." : termin.datum;
  return {
    title: was + " in " + n + " Tagen",
    body: "Am " + tagMonat + " um " + start + " Uhr \u2013 trag es dir ein!",
  };
}

function dueReminder(now, termine, regeln) {
  for (const t of termine) {
    for (const r of regeln) {
      const ziel = faelligAm(t, r);
      if (ziel.date === now.date && ziel.hour === now.hour) {
        return textFuer(t, r);
      }
    }
  }
  return null;
}

export default async function handler() {
  const now = berlinNow();
  const termine = await termineLaden();
  const regeln = await regelnLaden();
  const reminder = dueReminder(now, termine, regeln);

  if (!reminder) {
    return new Response(JSON.stringify({ sent: 0, reason: "kein Termin faellig" }), { status: 200 });
  }

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );

  const payload = JSON.stringify({
    title: reminder.title,
    body: reminder.body,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    url: "/benachrichtigungen",
  });

  const store = getStore({ name: "nina-pushabos", consistency: "strong" });
  const { blobs } = await store.list();

  let sent = 0;
  let removed = 0;

  await Promise.all(
    blobs.map(async ({ key }) => {
      const sub = await store.get(key, { type: "json" });
      if (!sub) return;
      try {
        await webpush.sendNotification(sub, payload);
        sent += 1;
      } catch (err) {
        const text = String(err.body || err.message || "");
        if (
          err.statusCode === 403 ||
          err.statusCode === 404 ||
          err.statusCode === 410 ||
          text.includes("VapidPkHashMismatch")
        ) {
          await store.delete(key);
          removed += 1;
        }
      }
    })
  );

  return new Response(JSON.stringify({ sent, removed }), { status: 200 });
}

export const config = { schedule: "0 * * * *" };
