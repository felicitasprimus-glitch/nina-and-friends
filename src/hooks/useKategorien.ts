import { useEffect, useState } from "react";
import type { Category } from "../types";
import {
  alleKategorien as eingebautAlle,
  hauptKategorien as eingebautHaupt,
} from "../data/content";

interface EigeneKategorie {
  slug: string;
  title: string;
  icon?: string;
  parent?: string;
}

let zwischenspeicher: Category[] | null = null;
let verstecktCache: string[] = [];
let namenCache: Record<string, string> = {};
let reiheCache: Record<string, number> = {};
let beschreibungCache: Record<string, string> = {};
let schnellCache: QuickLink[] | null = null;

export interface QuickLink {
  label: string;
  to: string;
  icon: string;
}

export interface Termin {
  id: string;
  titel: string;
  untertitel?: string;
  datum: string;
  uhrzeit?: string;
  link?: string;
  erinnern?: boolean;
}

export interface Banner {
  titel: string;
  text: string;
  knopf: string;
  ziel: string;
  aus?: boolean;
}

let termineCache: Termin[] = [];
let bannerCache: Banner | null = null;

export function useKategorien() {
  const [eigene, setEigene] = useState<Category[]>(zwischenspeicher || []);
  const [versteckt, setVersteckt] = useState<string[]>(verstecktCache);
  const [namen, setNamen] = useState<Record<string, string>>(namenCache);
  const [reihe, setReihe] = useState<Record<string, number>>(reiheCache);
  const [beschreibungen, setBeschreibungen] =
    useState<Record<string, string>>(beschreibungCache);
  const [schnellzugriffe, setSchnellzugriffe] = useState<QuickLink[] | null>(
    schnellCache
  );
  const [termine, setTermine] = useState<Termin[]>(termineCache);
  const [banner, setBanner] = useState<Banner | null>(bannerCache);

  useEffect(() => {
    let aktiv = true;
    const laden = () => {
      fetch("/api/kategorien", { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          if (!aktiv) return;
          const liste: Category[] = ((d.kategorien || []) as EigeneKategorie[]).map(
            (k) => ({
              slug: k.slug,
              title: k.title,
              icon: k.icon || "Folder",
              description: "",
              parent: k.parent || undefined,
            })
          );
          zwischenspeicher = liste;
          verstecktCache = d.versteckt || [];
          namenCache = d.namen || {};
          reiheCache = d.reihe || {};
          beschreibungCache = d.beschreibungen || {};
          schnellCache = Array.isArray(d.schnellzugriffe)
            ? d.schnellzugriffe
            : null;
          termineCache = Array.isArray(d.termine) ? d.termine : [];
          bannerCache = d.banner && typeof d.banner === "object" ? d.banner : null;
          setEigene(liste);
          setVersteckt(d.versteckt || []);
          setNamen(d.namen || {});
          setReihe(d.reihe || {});
          setBeschreibungen(d.beschreibungen || {});
          setSchnellzugriffe(
            Array.isArray(d.schnellzugriffe) ? d.schnellzugriffe : null
          );
          setTermine(Array.isArray(d.termine) ? d.termine : []);
          setBanner(d.banner && typeof d.banner === "object" ? d.banner : null);
        })
        .catch(() => {});
    };

    laden();
    const beiFokus = () => {
      if (document.visibilityState === "visible") laden();
    };
    window.addEventListener("focus", beiFokus);
    document.addEventListener("visibilitychange", beiFokus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") laden();
    }, 60000);

    return () => {
      aktiv = false;
      window.removeEventListener("focus", beiFokus);
      document.removeEventListener("visibilitychange", beiFokus);
      window.clearInterval(timer);
    };
  }, []);

  const sichtbar = (k: Category) => !versteckt.includes(k.slug);
  // Im Admin vergebene Namen gehen vor
  const umbenannt = (k: Category): Category => {
    let neu = k;
    if (namen[k.slug]) neu = { ...neu, title: namen[k.slug] };
    if (beschreibungen[k.slug] !== undefined)
      neu = { ...neu, description: beschreibungen[k.slug] };
    return neu;
  };

  const roh: Category[] = [...eingebautAlle, ...eigene]
    .filter(sichtbar)
    .map(umbenannt);

  // Selbst festgelegte Reihenfolge zuerst, alles ohne Position danach
  const nachPosition = (liste: Category[]) =>
    [...liste].sort((a, b) => {
      const pa = reihe[a.slug] || 0;
      const pb = reihe[b.slug] || 0;
      if (pa && pb) return pa - pb;
      if (pa) return -1;
      if (pb) return 1;
      return 0;
    });

  // Jede Unterkategorie direkt hinter ihre Hauptkategorie stellen,
  // beliebig tief verschachtelt (Kategorie > Unterordner > Unterordner ...)
  const alle: Category[] = [];
  const tiefe: Record<string, number> = {};
  const schonDrin = new Set<string>();

  const einhaengen = (eltern: string, stufe: number) => {
    if (stufe > 8) return; // Sicherheitsnetz gegen Ringe
    nachPosition(roh.filter((k) => (k.parent || "") === eltern)).forEach((k) => {
      if (schonDrin.has(k.slug)) return;
      alle.push(k);
      tiefe[k.slug] = stufe;
      schonDrin.add(k.slug);
      einhaengen(k.slug, stufe + 1);
    });
  };
  einhaengen("", 0);

  // Reste, deren uebergeordnete Kategorie fehlt oder ausgeblendet ist
  roh.forEach((k) => {
    if (!schonDrin.has(k.slug)) {
      alle.push(k);
      tiefe[k.slug] = 0;
    }
  });

  const haupt: Category[] = nachPosition(
    [...eingebautHaupt, ...eigene.filter((k) => !k.parent)]
      .filter(sichtbar)
      .map(umbenannt)
  );
  const finde = (slug: string) => alle.find((c) => c.slug === slug);
  const unter = (slug: string) => alle.filter((c) => c.parent === slug);

  return {
    alle,
    haupt,
    eigene,
    versteckt,
    namen,
    beschreibungen,
    reihe,
    schnellzugriffe,
    termine,
    banner,
    tiefe,
    finde,
    unter,
  };
}
