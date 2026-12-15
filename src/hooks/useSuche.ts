// Suche ueber alles: hochgeladene Dateien, eigene Seiten und Bereiche.
// Vorher lief die Suche nur ueber die Seiten - die Dateien, also der
// groesste Teil der App, waren gar nicht dabei.

import { useMemo } from "react";
import { useContent } from "./useContent";
import { useDateien, type DateiEintrag } from "./useDateien";
import { useKategorien } from "./useKategorien";
import type { Category, ContentItem } from "../types";

// Gross/klein, Umlaute und Trennzeichen sollen keine Rolle spielen.
// "Rezeptheft", "rezept heft" und "REZEPT_HEFT" finden dasselbe.
function normalisieren(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[_\-.,/()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface SuchErgebnis {
  dateien: DateiEintrag[];
  inhalte: ContentItem[];
  kategorien: Category[];
  gesamt: number;
}

const LEER: SuchErgebnis = {
  dateien: [],
  inhalte: [],
  kategorien: [],
  gesamt: 0,
};

export function useSuche(query: string): SuchErgebnis {
  const { contents } = useContent();
  const { dateien } = useDateien();
  const { alle } = useKategorien();

  return useMemo(() => {
    const q = normalisieren(query);
    if (!q) return LEER;

    // Mehrere Woerter muessen alle vorkommen, aber nicht in dieser Reihenfolge
    const woerter = q.split(" ").filter(Boolean);
    const trifft = (...felder: (string | undefined)[]) => {
      const heuhaufen = normalisieren(felder.filter(Boolean).join(" "));
      return woerter.every((w) => heuhaufen.includes(w));
    };

    const katName = (slug: string) =>
      alle.find((k) => k.slug === slug)?.title || "";

    // Treffer im Titel sind wichtiger als Treffer im Text
    const imTitel = (titel: string) => {
      const t = normalisieren(titel);
      return woerter.every((w) => t.includes(w));
    };

    const gefundeneDateien = dateien
      .filter((d) => trifft(d.titel, d.dateiname, katName(d.bereich)))
      .sort((a, b) => {
        const ta = imTitel(a.titel || a.dateiname) ? 0 : 1;
        const tb = imTitel(b.titel || b.dateiname) ? 0 : 1;
        if (ta !== tb) return ta - tb;
        return (a.titel || a.dateiname).localeCompare(
          b.titel || b.dateiname,
          "de"
        );
      });

    const gefundeneInhalte = contents.filter((c) =>
      trifft(c.title, c.description, c.body, katName(c.categorySlug))
    );

    const gefundeneKategorien = alle.filter((k) =>
      trifft(k.title, k.description)
    );

    return {
      dateien: gefundeneDateien,
      inhalte: gefundeneInhalte,
      kategorien: gefundeneKategorien,
      gesamt:
        gefundeneDateien.length +
        gefundeneInhalte.length +
        gefundeneKategorien.length,
    };
  }, [query, contents, dateien, alle]);
}
