// Was jemand ueber sich selbst eintraegt.
// Liegt auf dem eigenen Geraet - die App hat keine Anmeldung.
// Nur wer Erinnerungen einschaltet, schickt den Namen zusaetzlich mit,
// damit im Admin sichtbar ist, wer sie an hat.

import { useEffect, useState } from "react";

const SCHLUESSEL = "naf-name";
const EREIGNIS = "naf-name-geaendert";

export function nameLesen(): string {
  try {
    return localStorage.getItem(SCHLUESSEL) || "";
  } catch {
    return "";
  }
}

export function nameSpeichern(name: string): void {
  const sauber = name.trim().slice(0, 40);
  try {
    if (sauber) localStorage.setItem(SCHLUESSEL, sauber);
    else localStorage.removeItem(SCHLUESSEL);
  } catch {
    // Privater Modus - dann merkt sich das Geraet den Namen eben nicht
  }
  window.dispatchEvent(new Event(EREIGNIS));
}

// Damit die Startseite die Begruessung sofort mitbekommt
export function useName(): string {
  const [name, setName] = useState(nameLesen);
  useEffect(() => {
    const auffrischen = () => setName(nameLesen());
    window.addEventListener(EREIGNIS, auffrischen);
    window.addEventListener("storage", auffrischen);
    return () => {
      window.removeEventListener(EREIGNIS, auffrischen);
      window.removeEventListener("storage", auffrischen);
    };
  }, []);
  return name;
}
