// Admin-Schnittstelle fuer den Seiten-Baukasten.
//
// Speicher: Netlify Blobs (kein Airtable noetig).
// Benoetigte Umgebungsvariablen bei Netlify:
//   ADMIN_PASSWORT   - Passwort fuer den Admin-Bereich
//   ADMIN_GEHEIMNIS  - lange Zeichenfolge zum Signieren der Sitzung

import { getStore } from "@netlify/blobs";
import webpush from "web-push";

const SITZUNG_STUNDEN = 12;
const enc = new TextEncoder();

function bausteinStore() {
  return getStore({ name: "nina-bausteine", consistency: "strong" });
}
function medienStore() {
  return getStore({ name: "nina-medien", consistency: "strong" });
}
function dateienStore() {
  return getStore({ name: "nina-dateien", consistency: "strong" });
}
function kategorienStore() {
  return getStore({ name: "nina-kategorien", consistency: "strong" });
}
function verstecktStore() {
  return getStore({ name: "nina-kat-versteckt", consistency: "strong" });
}
// Eigene Namen, die einen Kategorietitel ueberschreiben (auch bei
// eingebauten Kategorien, die sonst nur im Code stehen).
function namenStore() {
  return getStore({ name: "nina-kat-namen", consistency: "strong" });
}
// Selbst festgelegte Reihenfolge der Kategorien (Slug -> Position)
function katReiheStore() {
  return getStore({ name: "nina-kat-reihe", consistency: "strong" });
}
// Die Kacheln im Schnellzugriff auf der Startseite
function schnellStore() {
  return getStore({ name: "nina-schnellzugriffe", consistency: "strong" });
}
// Team-Termine samt Push-Erinnerungen
function termineStore() {
  return getStore({ name: "nina-termine", consistency: "strong" });
}
// Wann die Push-Erinnerungen vor einem Termin verschickt werden
function erinnerungStore() {
  return getStore({ name: "nina-erinnerungen", consistency: "strong" });
}

// Push an alle, die Benachrichtigungen eingeschaltet haben.
// Schlaegt der Versand fehl, laeuft der Rest trotzdem weiter.
async function pushAnAlle(titel, text, ziel) {
  try {
    const fehlt = [
      "VAPID_PUBLIC_KEY",
      "VAPID_PRIVATE_KEY",
      "VAPID_SUBJECT",
    ].filter((name) => !process.env[name]);
    if (fehlt.length > 0) {
      return {
        sent: 0,
        fehler: "Bei Netlify fehlt: " + fehlt.join(", "),
      };
    }
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT,
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY
    );
    const payload = JSON.stringify({
      title: titel,
      body: text,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      url: ziel || "/benachrichtigungen",
    });

    const store = getStore({ name: "nina-pushabos", consistency: "strong" });
    const { blobs } = await store.list();
    const gesamt = blobs.length;
    let sent = 0;
    let removed = 0;
    const probleme = [];

    await Promise.all(
      blobs.map(async ({ key }) => {
        const sub = await store.get(key, { type: "json" });
        if (!sub) return;
        try {
          await webpush.sendNotification(sub, payload);
          sent += 1;
        } catch (err) {
          // Abgelaufene oder ungueltige Abos aufraeumen
          const text = String(err.body || err.message || "");
          const falscherSchluessel = text.includes("VapidPkHashMismatch");
          if (
            err.statusCode === 403 ||
            err.statusCode === 404 ||
            err.statusCode === 410 ||
            falscherSchluessel
          ) {
            await store.delete(key);
            removed += 1;
          } else {
            // Alles andere festhalten, damit man die Ursache sieht
            probleme.push(
              String(err.statusCode || "?") + " " + text.slice(0, 160)
            );
          }
        }
      })
    );
    return { sent, removed, gesamt, probleme: probleme.slice(0, 2) };
  } catch (err) {
    return { sent: 0, fehler: String(err.message || err) };
  }
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/\u00E4/g, "ae")
    .replace(/\u00F6/g, "oe")
    .replace(/\u00FC/g, "ue")
    .replace(/\u00DF/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Datei-Datensatz in die Form fuer App/Admin bringen
// Holt das Vorschaubild, das eine Seite selbst hinterlegt (og:image).
// Das ist dasselbe Bild, das z. B. WhatsApp beim Teilen eines Links zeigt.
// Schlaegt das fehl, bleibt die Kachel einfach ohne Bild.
async function bildAusSeite(seitenUrl) {
  try {
    const ziel = new URL(seitenUrl);
    if (ziel.protocol !== "https:" && ziel.protocol !== "http:") return null;

    const abbruch = AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined;
    const antwort = await fetch(ziel.href, {
      signal: abbruch,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; NinaAndFriends/1.0; +https://ninaandfriends.netlify.app)",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!antwort.ok) return null;
    const typ = antwort.headers.get("content-type") || "";
    if (!typ.includes("html")) return null;

    // Nur den Anfang lesen, die Angaben stehen im Kopf der Seite
    const html = (await antwort.text()).slice(0, 200000);
    const suchen = (name) => {
      const q = '["\\\']';
      const muster = new RegExp(
        "<meta[^>]+(?:property|name)=" + q + name + q + "[^>]*content=" + q + "([^\"']+)" + q,
        "i"
      );
      const treffer = html.match(muster);
      if (treffer) return treffer[1];
      // Die Attribute koennen auch in umgekehrter Reihenfolge stehen
      const muster2 = new RegExp(
        "<meta[^>]+content=" + q + "([^\"']+)" + q + "[^>]*(?:property|name)=" + q + name + q,
        "i"
      );
      const treffer2 = html.match(muster2);
      return treffer2 ? treffer2[1] : null;
    };

    const bildUrl =
      suchen("og:image") || suchen("twitter:image") || suchen("og:image:url");
    if (!bildUrl) return null;

    const volleUrl = new URL(bildUrl, ziel.href).href;
    const bildAntwort = await fetch(volleUrl, {
      signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    if (!bildAntwort.ok) return null;
    const bildTyp = bildAntwort.headers.get("content-type") || "image/jpeg";
    if (!bildTyp.startsWith("image/")) return null;
    const bytes = Buffer.from(await bildAntwort.arrayBuffer());
    if (bytes.length === 0 || bytes.length > 4 * 1024 * 1024) return null;
    return { bytes, typ: bildTyp };
  } catch {
    return null;
  }
}

function dateiAusgabe(r) {
  const art = r.art || "datei";
  const istBild = art === "datei" && String(r.typ || "").startsWith("image/");
  const url = r.urlExtern ? r.urlExtern : r.medienKey ? "/api/medien/" + r.medienKey : "";
  let vorschauUrl = "";
  if (r.vorschauKey) vorschauUrl = "/api/medien/" + r.vorschauKey;
  else if (r.vorschauExtern) vorschauUrl = r.vorschauExtern;
  else if (istBild) vorschauUrl = url;
  return {
    id: r.id,
    art,
    bereich: r.bereich || "",
    titel: r.ohneTitel ? "" : r.titel || r.dateiname || "",
    ohneTitel: r.ohneTitel === true,
    dateiname: r.dateiname || "",
    typ: r.typ || art,
    groesse: r.groesse || 0,
    erstellt: r.erstellt || 0,
    reihenfolge: r.reihenfolge || 0,
    url,
    vorschauUrl,
    istBild,
    // Fehlt das Feld, ist die Datei teilbar
    teilbar: r.nichtTeilbar !== true,
  };
}

// YouTube-Video-ID aus verschiedenen Link-Formaten holen
function youtubeId(link) {
  const s = String(link || "");
  const muster = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const m of muster) {
    const t = s.match(m);
    if (t) return t[1];
  }
  if (/^[a-zA-Z0-9_-]{11}$/.test(s.trim())) return s.trim();
  return "";
}

/* ---------- Anmeldung (HMAC-signierte Sitzung) ---------- */

async function signiere(daten, geheimnis) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(geheimnis),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(daten));
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function erstelleToken(geheimnis) {
  const ablauf = Date.now() + SITZUNG_STUNDEN * 3600 * 1000;
  const daten = String(ablauf);
  return daten + "." + (await signiere(daten, geheimnis));
}

async function tokenGueltig(token, geheimnis) {
  if (!token || !geheimnis) return false;
  const teile = String(token).split(".");
  if (teile.length !== 2) return false;
  const [daten, sig] = teile;
  const erwartet = await signiere(daten, geheimnis);
  if (sig !== erwartet) return false;
  return Number(daten) > Date.now();
}

function json(inhalt, status = 200) {
  return new Response(JSON.stringify(inhalt), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/* ---------- Bausteine (in Netlify Blobs) ---------- */

function neuerBaustein(body, id) {
  return {
    id,
    seite: body.seite || "",
    reihenfolge: Number(body.reihenfolge) || 0,
    typ: body.typ || "Text",
    text: body.text || "",
    link: body.link || "",
    knopftext: body.knopftext || "",
    seitentitel: body.seitentitel || "",
    seitentext: body.seitentext || "",
    design: body.design || "",
    bereich: body.bereich || "",
    fuerKunden: body.fuerKunden === true,
    aktiv: body.aktiv !== false,
    medienUrl: "",
    medienName: "",
    medienTyp: "",
    // Nur wenn ausdruecklich abgewaehlt, kann das Team ihn nicht uebernehmen
    nichtNutzbar: body.nutzbar === false,
  };
}

// Aenderbare Felder aus dem Baukasten uebernehmen (Seite und Medien bleiben erhalten)
function uebernehmen(alt, b) {
  const neu = { ...alt };
  if (b.reihenfolge !== undefined) neu.reihenfolge = Number(b.reihenfolge) || 0;
  if (b.typ !== undefined) neu.typ = b.typ;
  if (b.text !== undefined) neu.text = b.text;
  if (b.link !== undefined) neu.link = b.link;
  if (b.knopftext !== undefined) neu.knopftext = b.knopftext;
  if (b.seitentitel !== undefined) neu.seitentitel = b.seitentitel;
  if (b.seitentext !== undefined) neu.seitentext = b.seitentext;
  if (b.design !== undefined) neu.design = b.design;
  if (b.bereich !== undefined) neu.bereich = b.bereich;
  if (b.fuerKunden !== undefined) neu.fuerKunden = b.fuerKunden === true;
  if (b.aktiv !== undefined) neu.aktiv = b.aktiv !== false;
  if (b.nutzbar !== undefined) neu.nichtNutzbar = b.nutzbar === false;
  return neu;
}

async function alleBausteine() {
  const store = bausteinStore();
  const { blobs } = await store.list();
  const alle = await Promise.all(
    blobs.map((b) => store.get(b.key, { type: "json" }))
  );
  return alle.filter(Boolean);
}

/* ---------- Anfragen ---------- */

export default async function handler(request) {
  const passwort = process.env.ADMIN_PASSWORT;
  const geheimnis = process.env.ADMIN_GEHEIMNIS;

  const url = new URL(request.url);
  const aktion = url.pathname.replace(/^\/api\/admin\/?/, "").replace(/\/$/, "");

  // --- Anmelden ---
  if (aktion === "login") {
    if (request.method !== "POST") return json({ error: "Nur POST" }, 405);
    if (!passwort || !geheimnis) {
      return json(
        { error: "Admin-Bereich ist noch nicht eingerichtet (ADMIN_PASSWORT fehlt)." },
        503
      );
    }
    let koerper = {};
    try {
      koerper = await request.json();
    } catch {
      return json({ error: "Ungueltige Anfrage" }, 400);
    }
    if (!koerper.passwort || koerper.passwort !== passwort) {
      await new Promise((r) => setTimeout(r, 700));
      return json({ error: "Passwort stimmt nicht." }, 401);
    }
    return json({ token: await erstelleToken(geheimnis) });
  }

  // --- Ab hier: Anmeldung noetig ---
  const kopf = request.headers.get("authorization") || "";
  const sitzung = kopf.replace(/^Bearer\s+/i, "");
  if (!(await tokenGueltig(sitzung, geheimnis))) {
    return json({ error: "Nicht angemeldet" }, 401);
  }

  try {
    const store = bausteinStore();

    // --- Alle Seiten auflisten ---
    if (aktion === "seiten" && request.method === "GET") {
      const alle = await alleBausteine();
      const namen = new Map();
      for (const b of alle) {
        if (!b.seite) continue;
        const v = namen.get(b.seite) || { name: b.seite, anzahl: 0, titel: "", bereich: "" };
        v.anzahl += 1;
        if (b.seitentitel) v.titel = b.seitentitel;
        if (b.bereich) v.bereich = b.bereich;
        namen.set(b.seite, v);
      }
      return json({ seiten: [...namen.values()] });
    }

    // --- Bausteine einer Seite ---
    if (aktion === "bausteine" && request.method === "GET") {
      const seite = url.searchParams.get("seite") || "";
      const alle = await alleBausteine();
      const bausteine = alle
        .filter((b) => b.seite === seite)
        .sort((a, b) => a.reihenfolge - b.reihenfolge);
      return json({ bausteine });
    }

    // --- Baustein anlegen ---
    if (aktion === "bausteine" && request.method === "POST") {
      const body = await request.json();
      const id = crypto.randomUUID();
      const baustein = neuerBaustein(body, id);
      await store.setJSON(id, baustein);
      return json({ baustein });
    }

    // --- Baustein(e) aendern ---
    if (aktion === "bausteine" && request.method === "PATCH") {
      const body = await request.json();
      const liste = Array.isArray(body.bausteine) ? body.bausteine : [body];
      const ergebnis = [];
      for (const b of liste) {
        if (!b.id) continue;
        const alt = await store.get(b.id, { type: "json" });
        if (!alt) continue;
        const neu = uebernehmen(alt, b);
        await store.setJSON(b.id, neu);
        ergebnis.push(neu);
      }
      return json({ bausteine: ergebnis });
    }

    // --- Baustein loeschen (samt Medien) ---
    if (aktion === "bausteine" && request.method === "DELETE") {
      const id = url.searchParams.get("id");
      if (!id) return json({ error: "id fehlt" }, 400);
      await store.delete(id);
      try {
        await medienStore().delete(id);
      } catch {
        // kein Medium vorhanden - egal
      }
      return json({ ok: true });
    }

    // --- Bild oder Datei hochladen ---
    if (aktion === "upload" && request.method === "POST") {
      const body = await request.json();
      if (!body.id || !body.datei || !body.dateiname) {
        return json({ error: "id, datei und dateiname noetig" }, 400);
      }
      const alt = await store.get(body.id, { type: "json" });
      if (!alt) return json({ error: "Baustein nicht gefunden" }, 404);

      const bytes = Buffer.from(body.datei, "base64");
      if (bytes.length > 5 * 1024 * 1024) {
        return json({ error: "Die Datei ist zu gross. Erlaubt sind hoechstens 5 MB." }, 413);
      }
      const typ = body.typ || "application/octet-stream";
      await medienStore().set(body.id, bytes, {
        metadata: { contentType: typ, filename: body.dateiname },
      });

      alt.medienUrl = "/api/medien/" + body.id;
      alt.medienName = body.dateiname;
      alt.medienTyp = typ;
      await store.setJSON(body.id, alt);

      return json({ ok: true });
    }

    // --- Signierte Upload-URL fuer Supabase erzeugen (umgeht RLS) ---
    if (aktion === "signed-upload" && request.method === "POST") {
      const SUPA_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
      const SERVICE = process.env.SUPABASE_SERVICE_KEY;
      if (!SUPA_URL || !SERVICE) {
        return json(
          { error: "Supabase Server-Schluessel fehlt (SUPABASE_SERVICE_KEY in Netlify setzen)." },
          503
        );
      }
      const body = await request.json();
      const name = String(body.dateiname || "datei")
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "");
      const bucket = "dateien";
      const pfad =
        "uploads/" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + "-" + name;

      const res = await fetch(
        SUPA_URL + "/storage/v1/object/upload/sign/" + bucket + "/" + pfad,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + SERVICE,
            "Content-Type": "application/json",
          },
          body: "{}",
        }
      );
      if (!res.ok) {
        const t = await res.text();
        return json({ error: "Supabase " + res.status + ": " + t.slice(0, 200) }, 502);
      }
      const data = await res.json();
      let token = "";
      try {
        token = new URL("http://x" + data.url).searchParams.get("token") || "";
      } catch {
        token = "";
      }
      const publicUrl =
        SUPA_URL + "/storage/v1/object/public/" + bucket + "/" + pfad;
      return json({ pfad, token, publicUrl });
    }

    // --- Dateien pro Kategorie: auflisten ---
    if (aktion === "dateien" && request.method === "GET") {
      const ds = dateienStore();
      const { blobs } = await ds.list();
      const alle = (
        await Promise.all(blobs.map((b) => ds.get(b.key, { type: "json" })))
      ).filter(Boolean);
      alle.sort((a, b) => {
        const ra = a.reihenfolge || 0;
        const rb = b.reihenfolge || 0;
        if (ra && rb) return ra - rb;
        if (ra) return -1;
        if (rb) return 1;
        return (b.erstellt || 0) - (a.erstellt || 0);
      });
      return json({ dateien: alle.map(dateiAusgabe) });
    }

    // --- Eintrag anlegen (Datei-Upload, YouTube oder Link) ---
    if (aktion === "dateien" && request.method === "POST") {
      const body = await request.json();
      const art = body.art || "datei";
      const id = crypto.randomUUID();
      const rec = {
        id,
        art,
        bereich: body.bereich || "",
        titel: (body.titel || "").trim(),
        // Ausdruecklich ohne Titel: dann bleibt die Kachel unbeschriftet
        ohneTitel: body.ohneTitel === true,
        // Nur wenn ausdruecklich abgewaehlt, ist die Datei nicht teilbar
        nichtTeilbar: body.teilbar === false,
        erstellt: Date.now(),
        medienKey: "",
        vorschauKey: "",
        urlExtern: "",
        vorschauExtern: "",
        dateiname: "",
        typ: art,
        groesse: 0,
      };
      const ms = medienStore();

      // optionales Vorschaubild (fuer Datei und Link)
      const vorschauSpeichern = async () => {
        if (!body.vorschau) return;
        const vbytes = Buffer.from(body.vorschau, "base64");
        if (vbytes.length <= 5 * 1024 * 1024) {
          rec.vorschauKey = "dv_" + id;
          await ms.set(rec.vorschauKey, vbytes, {
            metadata: { contentType: body.vorschauTyp || "image/jpeg", filename: "vorschau" },
          });
        }
      };

      if (art === "youtube") {
        const vid = youtubeId(body.youtubeUrl || "");
        if (!vid) return json({ error: "Kein gueltiger YouTube-Link." }, 400);
        rec.urlExtern = "https://www.youtube.com/watch?v=" + vid;
        rec.vorschauExtern = "https://img.youtube.com/vi/" + vid + "/hqdefault.jpg";
        if (!rec.ohneTitel) rec.titel = rec.titel || "YouTube-Video";
        rec.typ = "youtube";
      } else if (art === "link") {
        if (!body.linkUrl) return json({ error: "Bitte einen Link angeben." }, 400);
        rec.urlExtern = body.linkUrl;
        if (!rec.ohneTitel) rec.titel = rec.titel || body.linkUrl;
        rec.typ = "link";
        await vorschauSpeichern();
        // Kein eigenes Bild mitgegeben: von der verlinkten Seite holen
        if (!rec.vorschauKey) {
          const gefunden = await bildAusSeite(body.linkUrl);
          if (gefunden) {
            rec.vorschauKey = "dv_" + id;
            await ms.set(rec.vorschauKey, gefunden.bytes, {
              metadata: { contentType: gefunden.typ, filename: "vorschau" },
            });
          }
        }
      } else {
        // art === "datei"
        if (body.urlExtern) {
          // Datei liegt extern (z. B. Supabase) - nur Metadaten speichern
          rec.urlExtern = body.urlExtern;
          rec.dateiname = body.dateiname || "";
          rec.typ = body.typ || "application/octet-stream";
          rec.groesse = Number(body.groesse) || 0;
          if (!rec.ohneTitel) rec.titel = rec.titel || rec.dateiname;
          if (body.vorschauExtern) rec.vorschauExtern = body.vorschauExtern;
          else await vorschauSpeichern();
        } else {
          if (!body.datei || !body.dateiname) {
            return json({ error: "datei und dateiname noetig" }, 400);
          }
          const bytes = Buffer.from(body.datei, "base64");
          if (bytes.length > 5 * 1024 * 1024) {
            return json(
              { error: "Die Datei ist zu gross. Fuer Grosses bitte Supabase, YouTube oder Externer Link nutzen." },
              413
            );
          }
          rec.medienKey = "d_" + id;
          rec.dateiname = body.dateiname;
          rec.typ = body.typ || "application/octet-stream";
          rec.groesse = bytes.length;
          if (!rec.ohneTitel) rec.titel = rec.titel || body.dateiname;
          await ms.set(rec.medienKey, bytes, {
            metadata: { contentType: rec.typ, filename: body.dateiname },
          });
          await vorschauSpeichern();
        }
      }

      await dateienStore().setJSON(id, rec);
      return json({ datei: dateiAusgabe(rec) });
    }

    // --- Datei loeschen ---
    // --- Reihenfolge der Kacheln innerhalb einer Kategorie speichern ---
    if (aktion === "dateien" && request.method === "PATCH") {
      const body = await request.json();

      // Titel eines einzelnen Eintrags aendern
      if (body.id && body.titel !== undefined) {
        const ds = dateienStore();
        const rec = await ds.get(String(body.id), { type: "json" });
        if (!rec) return json({ error: "Eintrag nicht gefunden" }, 404);
        const titel = String(body.titel || "").trim();
        if (titel.length > 120)
          return json({ error: "Der Titel ist zu lang (max. 120 Zeichen)." }, 400);
        const neu = { ...rec, titel, ohneTitel: titel === "" };
        await ds.setJSON(String(body.id), neu);
        return json({ datei: dateiAusgabe(neu) });
      }

      // Teilen erlauben oder sperren
      if (body.id && body.teilbar !== undefined) {
        const ds = dateienStore();
        const rec = await ds.get(String(body.id), { type: "json" });
        if (!rec) return json({ error: "Eintrag nicht gefunden" }, 404);
        const neu = { ...rec, nichtTeilbar: body.teilbar === false };
        await ds.setJSON(String(body.id), neu);
        return json({ datei: dateiAusgabe(neu) });
      }

      const ids = Array.isArray(body.ids) ? body.ids : [];
      if (ids.length === 0) return json({ error: "Keine Eintraege." }, 400);
      const ds = dateienStore();
      let n = 0;
      for (let i = 0; i < ids.length; i++) {
        const rec = await ds.get(ids[i], { type: "json" });
        if (!rec) continue;
        await ds.setJSON(ids[i], { ...rec, reihenfolge: i + 1 });
        n++;
      }
      return json({ ok: true, anzahl: n });
    }

    if (aktion === "dateien" && request.method === "DELETE") {
      const id = url.searchParams.get("id");
      if (!id) return json({ error: "id fehlt" }, 400);
      const ds = dateienStore();
      const rec = await ds.get(id, { type: "json" });
      await ds.delete(id);
      if (rec) {
        const ms = medienStore();
        if (rec.medienKey) {
          try {
            await ms.delete(rec.medienKey);
          } catch {
            // egal
          }
        }
        if (rec.vorschauKey) {
          try {
            await ms.delete(rec.vorschauKey);
          } catch {
            // egal
          }
        }
      }
      return json({ ok: true });
    }

    // --- Eigene Kategorien: auflisten ---
    if (aktion === "kategorien" && request.method === "GET") {
      const ks = kategorienStore();
      const { blobs } = await ks.list();
      const alle = (
        await Promise.all(blobs.map((b) => ks.get(b.key, { type: "json" })))
      ).filter(Boolean);
      alle.sort((a, b) => (a.erstellt || 0) - (b.erstellt || 0));
      return json({ kategorien: alle });
    }

    // --- Eigene Kategorie anlegen ---
    if (aktion === "kategorien" && request.method === "POST") {
      const body = await request.json();
      const titel = String(body.titel || "").trim();
      if (!titel) return json({ error: "Bitte einen Namen angeben." }, 400);
      let slug = slugify(titel);
      if (!slug) slug = "kategorie";
      const ks = kategorienStore();
      // eindeutigen Slug sicherstellen
      let s = slug;
      let n = 2;
      while (await ks.get(s, { type: "json" })) {
        s = slug + "-" + n;
        n += 1;
      }
      const rec = {
        slug: s,
        title: titel,
        icon: body.icon || "Folder",
        parent: body.parent || "",
        erstellt: Date.now(),
      };
      await ks.setJSON(s, rec);
      return json({ kategorie: rec });
    }

    // --- Eigene Kategorie loeschen ---
    if (aktion === "kategorien" && request.method === "DELETE") {
      const slug = url.searchParams.get("slug");
      if (!slug) return json({ error: "slug fehlt" }, 400);
      const ks = kategorienStore();
      const { blobs } = await ks.list();
      const alle = (
        await Promise.all(blobs.map((b) => ks.get(b.key, { type: "json" })))
      ).filter(Boolean);

      // Alles einsammeln, was unterhalb haengt - ueber alle Ebenen
      const weg = new Set([slug]);
      let nochmal = true;
      while (nochmal) {
        nochmal = false;
        for (const k of alle) {
          if (!weg.has(k.slug) && k.parent && weg.has(k.parent)) {
            weg.add(k.slug);
            nochmal = true;
          }
        }
      }
      for (const s of weg) {
        try {
          await ks.delete(s);
        } catch {
          // war schon weg
        }
      }
      return json({ ok: true, geloescht: [...weg] });
    }

    // --- Eigene Kategorienamen: auflisten ---
    if (aktion === "kategorienamen" && request.method === "GET") {
      const ns = namenStore();
      const { blobs } = await ns.list();
      const namen = {};
      const beschreibungen = {};
      for (const b of blobs) {
        const wert = await ns.get(b.key, { type: "json" });
        if (!wert) continue;
        if (wert.titel) namen[b.key] = wert.titel;
        if (typeof wert.beschreibung === "string")
          beschreibungen[b.key] = wert.beschreibung;
      }
      return json({ namen, beschreibungen });
    }

    // --- Kategorie umbenennen ---
    if (aktion === "kategorienamen" && request.method === "POST") {
      const body = await request.json();
      const slug = String(body.slug || "").trim();
      if (!slug) return json({ error: "slug fehlt" }, 400);

      const ns = namenStore();
      const bisher = (await ns.get(slug, { type: "json" })) || { slug };

      // Name nur aendern, wenn einer mitgeschickt wurde
      if (body.titel !== undefined) {
        const titel = String(body.titel || "").trim();
        if (!titel) return json({ error: "Bitte einen Namen angeben." }, 400);
        if (titel.length > 60)
          return json({ error: "Der Name ist zu lang (max. 60 Zeichen)." }, 400);
        bisher.titel = titel;
        // Eigene Kategorien direkt umbenennen, der Slug bleibt gleich,
        // damit die zugeordneten Dateien erhalten bleiben.
        const ks = kategorienStore();
        const eigene = await ks.get(slug, { type: "json" });
        if (eigene) await ks.setJSON(slug, { ...eigene, title: titel });
      }

      // Beschreibung unter der Ueberschrift
      if (body.beschreibung !== undefined) {
        const text = String(body.beschreibung || "").trim();
        if (text.length > 300)
          return json({ error: "Der Text ist zu lang (max. 300 Zeichen)." }, 400);
        bisher.beschreibung = text;
      }

      await ns.setJSON(slug, { ...bisher, slug });
      return json({ ok: true, ...bisher });
    }

    // --- Umbenennung zuruecknehmen (Originalname gilt wieder) ---
    if (aktion === "kategorienamen" && request.method === "DELETE") {
      const slug = url.searchParams.get("slug");
      if (!slug) return json({ error: "slug fehlt" }, 400);
      await namenStore().delete(slug);
      return json({ ok: true });
    }

    // --- Reihenfolge der Kategorien: auflisten ---
    if (aktion === "kategoriereihe" && request.method === "GET") {
      const rs = katReiheStore();
      const { blobs } = await rs.list();
      const reihe = {};
      for (const b of blobs) {
        const wert = await rs.get(b.key, { type: "json" });
        if (wert && typeof wert.pos === "number") reihe[b.key] = wert.pos;
      }
      return json({ reihe });
    }

    // --- Reihenfolge speichern (Liste von Slugs in gewuenschter Folge) ---
    if (aktion === "kategoriereihe" && request.method === "POST") {
      const body = await request.json();
      const slugs = Array.isArray(body.slugs) ? body.slugs : [];
      if (slugs.length === 0) return json({ error: "Keine Kategorien." }, 400);
      const rs = katReiheStore();
      for (let i = 0; i < slugs.length; i++) {
        await rs.setJSON(String(slugs[i]), { slug: slugs[i], pos: i + 1 });
      }
      return json({ ok: true, anzahl: slugs.length });
    }

    // --- Banner auf der Startseite: lesen ---
    if (aktion === "banner" && request.method === "GET") {
      const bs = getStore({ name: "nina-banner", consistency: "strong" });
      const wert = await bs.get("banner", { type: "json" });
      return json({ banner: wert && typeof wert === "object" ? wert : null });
    }

    // --- Banner speichern ---
    if (aktion === "banner" && request.method === "POST") {
      const body = await request.json();
      const bs = getStore({ name: "nina-banner", consistency: "strong" });
      // Alles leer: zurueck zu den eingebauten Texten
      const titel = String(body.titel || "").trim().slice(0, 80);
      const text = String(body.text || "").trim().slice(0, 200);
      const knopf = String(body.knopf || "").trim().slice(0, 40);
      const ziel = String(body.ziel || "").trim().slice(0, 200);
      if (!titel && !text && !knopf) {
        await bs.delete("banner");
        return json({ banner: null });
      }
      const banner = { titel, text, knopf, ziel, aus: body.aus === true };
      await bs.setJSON("banner", banner);
      return json({ banner });
    }

    // --- Schnellzugriffe der Startseite: auflisten ---
    if (aktion === "schnellzugriffe" && request.method === "GET") {
      const liste = await schnellStore().get("liste", { type: "json" });
      return json({ schnellzugriffe: Array.isArray(liste) ? liste : null });
    }

    // --- Schnellzugriffe speichern (ganze Liste auf einmal) ---
    if (aktion === "schnellzugriffe" && request.method === "POST") {
      const body = await request.json();
      const roh = Array.isArray(body.schnellzugriffe) ? body.schnellzugriffe : [];
      if (roh.length > 12)
        return json({ error: "Hoechstens 12 Schnellzugriffe." }, 400);
      const liste = roh
        .map((q) => ({
          label: String(q.label || "").trim().slice(0, 40),
          to: String(q.to || "").trim().slice(0, 200),
          icon: String(q.icon || "Sparkles").trim().slice(0, 40),
        }))
        .filter((q) => q.label && q.to);
      await schnellStore().setJSON("liste", liste);
      return json({ ok: true, schnellzugriffe: liste });
    }

    // --- Termine: auflisten ---
    if (aktion === "termine" && request.method === "GET") {
      const ts = termineStore();
      const { blobs } = await ts.list();
      const alle = (
        await Promise.all(blobs.map((b) => ts.get(b.key, { type: "json" })))
      ).filter(Boolean);
      alle.sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
      return json({ termine: alle });
    }

    // --- Termin anlegen oder aendern ---
    if (aktion === "termine" && request.method === "POST") {
      const body = await request.json();
      const titel = String(body.titel || "").trim();
      const datum = String(body.datum || "").trim();
      if (!titel) return json({ error: "Bitte einen Titel angeben." }, 400);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(datum))
        return json({ error: "Bitte ein Datum angeben." }, 400);
      const uhrzeit = String(body.uhrzeit || "").trim();
      if (uhrzeit && !/^\d{2}:\d{2}$/.test(uhrzeit))
        return json({ error: "Uhrzeit bitte als HH:MM angeben." }, 400);

      const id = String(body.id || "").trim() || crypto.randomUUID();
      const rec = {
        id,
        titel,
        untertitel: String(body.untertitel || "").trim(),
        datum,
        uhrzeit: uhrzeit || "20:00",
        link: String(body.link || "").trim(),
        // Push-Erinnerung: am Vortag 18 Uhr und eine Stunde vorher
        erinnern: body.erinnern !== false,
        erstellt: Date.now(),
      };
      await termineStore().setJSON(id, rec);

      // Auf Wunsch das Team sofort informieren
      let push = null;
      if (body.benachrichtigen === true) {
        const teile = String(rec.datum).split("-");
        const tagMonat =
          teile.length === 3 ? teile[2] + "." + teile[1] + "." : rec.datum;
        const neuerTermin = !body.id;
        push = await pushAnAlle(
          neuerTermin ? "Neuer Termin" : "Termin ge\u00E4ndert",
          rec.titel + " am " + tagMonat + " um " + rec.uhrzeit + " Uhr",
          "/benachrichtigungen"
        );
      }
      return json({ termin: rec, push });
    }

    // --- Erinnerungs-Zeitpunkte: auflisten ---
    // --- Wer hat die Erinnerungen eingeschaltet? ---
    if (aktion === "pushabos" && request.method === "GET") {
      const store = getStore({ name: "nina-pushabos", consistency: "strong" });
      const { blobs } = await store.list();
      const leute = [];
      await Promise.all(
        blobs.map(async ({ key }) => {
          const sub = await store.get(key, { type: "json" });
          if (!sub) return;
          leute.push({
            name: String(sub.name || "").trim(),
            seit: sub.seit || "",
          });
        })
      );
      // Mit Namen zuerst, danach alphabetisch
      leute.sort((a, b) => {
        if (!a.name && b.name) return 1;
        if (a.name && !b.name) return -1;
        return a.name.localeCompare(b.name, "de");
      });
      return json({ anzahl: leute.length, leute });
    }

    if (aktion === "erinnerungen" && request.method === "GET") {
      const liste = await erinnerungStore().get("regeln", { type: "json" });
      return json({ erinnerungen: Array.isArray(liste) ? liste : null });
    }

    // --- Erinnerungs-Zeitpunkte speichern (ganze Liste auf einmal) ---
    if (aktion === "erinnerungen" && request.method === "POST") {
      const body = await request.json();
      const roh = Array.isArray(body.erinnerungen) ? body.erinnerungen : [];
      if (roh.length > 6)
        return json({ error: "Hoechstens 6 Erinnerungen je Termin." }, 400);

      const regeln = [];
      for (const r of roh) {
        const art = r.art === "stunden" ? "stunden" : "tage";
        const wert = Math.round(Number(r.wert));
        if (!Number.isFinite(wert) || wert < 0) continue;
        if (art === "tage") {
          if (wert < 1 || wert > 60) continue;
          const stunde = Math.round(Number(r.stunde));
          if (!Number.isFinite(stunde) || stunde < 0 || stunde > 23) continue;
          regeln.push({ art, wert, stunde });
        } else {
          if (wert < 1 || wert > 48) continue;
          regeln.push({ art, wert });
        }
      }
      await erinnerungStore().setJSON("regeln", regeln);
      return json({ ok: true, erinnerungen: regeln });
    }

    // --- Termin loeschen ---
    if (aktion === "termine" && request.method === "DELETE") {
      const id = url.searchParams.get("id");
      if (!id) return json({ error: "id fehlt" }, 400);
      await termineStore().delete(id);
      return json({ ok: true });
    }

    // --- Ausgeblendete (eingebaute) Kategorien: auflisten ---
    if (aktion === "versteckt" && request.method === "GET") {
      const vs = verstecktStore();
      const { blobs } = await vs.list();
      return json({ versteckt: blobs.map((b) => b.key) });
    }

    // --- Eingebaute Kategorie ausblenden ---
    if (aktion === "versteckt" && request.method === "POST") {
      const body = await request.json();
      if (!body.slug) return json({ error: "slug fehlt" }, 400);
      await verstecktStore().set(String(body.slug), "1");
      return json({ ok: true });
    }

    // --- Eingebaute Kategorie wieder einblenden ---
    if (aktion === "versteckt" && request.method === "DELETE") {
      const slug = url.searchParams.get("slug");
      if (!slug) return json({ error: "slug fehlt" }, 400);
      await verstecktStore().delete(slug);
      return json({ ok: true });
    }

    return json({ error: "Unbekannte Aktion" }, 404);
  } catch (err) {
    return json({ error: String(err.message || err) }, 500);
  }
}

export const config = { path: "/api/admin/*" };
