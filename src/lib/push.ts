// Client-Helfer fuer Web-Push.
// Der oeffentliche VAPID-Schluessel darf im Browser stehen.

import { nameLesen } from "./profil";

const VAPID_PUBLIC_KEY =
  "BE8ZXB74OIfDIRTcQN_WcADFppJwC6XNi9B-IuzG-Mw7lkmjl_5iPoZYscLJyIoHWK13vaFlwsZ5Guj5XmHao1s";

export type PushStatus = "unsupported" | "default" | "granted" | "denied";

// Laeuft die App als installierte PWA (Home-Bildschirm)?
export function istInstalliert(): boolean {
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return standalone || iosStandalone;
}

export function istIOS(): boolean {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

export function pushMoeglich(): boolean {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function pushStatus(): PushStatus {
  if (!pushMoeglich()) return "unsupported";
  return Notification.permission as PushStatus;
}

function schluesselUmwandeln(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const roh = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const daten = atob(roh);
  const out = new Uint8Array(daten.length);
  for (let i = 0; i < daten.length; i += 1) out[i] = daten.charCodeAt(i);
  return out;
}

// Gehoert eine bestehende Anmeldung noch zum aktuellen Schluessel?
function passtZumSchluessel(abo: PushSubscription, schluessel: Uint8Array): boolean {
  const vorhanden = abo.options && abo.options.applicationServerKey;
  if (!vorhanden) return false;
  const a = new Uint8Array(vorhanden as ArrayBuffer);
  if (a.length !== schluessel.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== schluessel[i]) return false;
  }
  return true;
}

// Erlaubnis holen, Abo anlegen und an den Server schicken.
// Gibt den neuen Status zurueck.
export async function erinnerungenAktivieren(): Promise<PushStatus> {
  if (!pushMoeglich()) return "unsupported";

  const erlaubnis = await Notification.requestPermission();
  if (erlaubnis !== "granted") return erlaubnis as PushStatus;

  const reg = await navigator.serviceWorker.ready;

  const gewuenscht = schluesselUmwandeln(VAPID_PUBLIC_KEY);

  let abo = await reg.pushManager.getSubscription();

  // Eine alte Anmeldung kann noch zu einem frueheren Schluessel gehoeren.
  // Die ist dann wertlos - abmelden und sauber neu anmelden.
  if (abo && !passtZumSchluessel(abo, gewuenscht)) {
    try {
      await abo.unsubscribe();
    } catch {
      // nicht schlimm - wir melden uns gleich neu an
    }
    abo = null;
  }

  if (!abo) {
    abo = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: gewuenscht as BufferSource,
    });
  }

  await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription: abo, name: nameLesen() }),
  });

  return "granted";
}

// Den Namen nachtragen, wenn er im Profil spaeter geaendert wird.
// Laeuft still im Hintergrund - wer keine Erinnerungen an hat, schickt nichts.
export async function namenMelden(): Promise<void> {
  if (!pushMoeglich()) return;
  if (Notification.permission !== "granted") return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const abo = await reg.pushManager.getSubscription();
    if (!abo) return;
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: abo, name: nameLesen() }),
    });
  } catch {
    // Nicht schlimm - beim naechsten Aktivieren geht der Name mit
  }
}
