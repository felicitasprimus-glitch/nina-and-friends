// Eigene Abfrage- und Nachfrage-Fenster.
//
// Vorher lief das ueber window.prompt und window.confirm. In einer zum
// Home-Bildschirm hinzugefuegten App zeigt iOS diese Fenster teilweise gar
// nicht an - dann passiert beim Antippen scheinbar nichts. Diese Variante
// ist normales HTML und funktioniert ueberall gleich.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

interface Offen {
  art: "frage" | "nachfrage";
  text: string;
  wert: string;
  mehrzeilig: boolean;
  bestaetigen: string;
  gefaehrlich: boolean;
}

interface DialogApi {
  // Nach einem Text fragen. Gibt null zurueck, wenn abgebrochen wurde.
  frage: (
    text: string,
    vorgabe?: string,
    einstellungen?: { mehrzeilig?: boolean; bestaetigen?: string }
  ) => Promise<string | null>;
  // Ja/Nein-Nachfrage
  nachfrage: (
    text: string,
    einstellungen?: { bestaetigen?: string; gefaehrlich?: boolean }
  ) => Promise<boolean>;
}

const DialogContext = createContext<DialogApi | null>(null);

export function useDialog(): DialogApi {
  const api = useContext(DialogContext);
  if (!api) throw new Error("useDialog braucht einen DialogProvider");
  return api;
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [offen, setOffen] = useState<Offen | null>(null);
  const [wert, setWert] = useState("");
  const aufloesen = useRef<((w: string | null | boolean) => void) | null>(null);
  const feld = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  const frage = useCallback<DialogApi["frage"]>((text, vorgabe = "", e = {}) => {
    setWert(vorgabe);
    setOffen({
      art: "frage",
      text,
      wert: vorgabe,
      mehrzeilig: e.mehrzeilig === true,
      bestaetigen: e.bestaetigen || "Speichern",
      gefaehrlich: false,
    });
    return new Promise<string | null>((res) => {
      aufloesen.current = res as (w: string | null | boolean) => void;
    });
  }, []);

  const nachfrage = useCallback<DialogApi["nachfrage"]>((text, e = {}) => {
    setOffen({
      art: "nachfrage",
      text,
      wert: "",
      mehrzeilig: false,
      bestaetigen: e.bestaetigen || "Ja, weiter",
      gefaehrlich: e.gefaehrlich !== false,
    });
    return new Promise<boolean>((res) => {
      aufloesen.current = res as (w: string | null | boolean) => void;
    });
  }, []);

  const schliessen = (ergebnis: string | null | boolean) => {
    setOffen(null);
    const res = aufloesen.current;
    aufloesen.current = null;
    if (res) res(ergebnis);
  };

  // Cursor ins Feld, sobald das Fenster aufgeht
  useEffect(() => {
    if (offen?.art === "frage") {
      const t = window.setTimeout(() => {
        feld.current?.focus();
        feld.current?.select();
      }, 30);
      return () => window.clearTimeout(t);
    }
  }, [offen]);

  // Escape bricht ab
  useEffect(() => {
    if (!offen) return;
    const taste = (e: KeyboardEvent) => {
      if (e.key === "Escape") schliessen(offen.art === "frage" ? null : false);
    };
    window.addEventListener("keydown", taste);
    return () => window.removeEventListener("keydown", taste);
  }, [offen]);

  return (
    <DialogContext.Provider value={{ frage, nachfrage }}>
      {children}

      {offen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          onClick={() => schliessen(offen.art === "frage" ? null : false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-greige-200 bg-offwhite p-5 shadow-xl"
          >
            <p className="mb-3 text-[14.5px] leading-relaxed text-ink">
              {offen.text}
            </p>

            {offen.art === "frage" ? (
              offen.mehrzeilig ? (
                <textarea
                  ref={(el) => {
                    feld.current = el;
                  }}
                  value={wert}
                  onChange={(e) => setWert(e.target.value)}
                  rows={4}
                  className="mb-4 w-full rounded-md border border-greige-200 bg-white px-3 py-2 text-[15px] outline-none focus:border-taupe-400"
                />
              ) : (
                <input
                  ref={(el) => {
                    feld.current = el;
                  }}
                  value={wert}
                  onChange={(e) => setWert(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") schliessen(wert);
                  }}
                  className="mb-4 h-11 w-full rounded-md border border-greige-200 bg-white px-3 text-[15px] outline-none focus:border-taupe-400"
                />
              )
            ) : null}

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => schliessen(offen.art === "frage" ? null : false)}
                className="h-11 flex-1 rounded-full border border-greige-200 bg-white text-[14px] font-medium text-ink-soft transition hover:bg-greige-100"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={() => schliessen(offen.art === "frage" ? wert : true)}
                className={
                  "h-11 flex-1 rounded-full text-[14px] font-semibold text-white transition " +
                  (offen.art === "nachfrage" && offen.gefaehrlich
                    ? "bg-[#B4493C] hover:bg-[#9c3e33]"
                    : "bg-taupe-600 hover:bg-taupe-700")
                }
              >
                {offen.bestaetigen}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </DialogContext.Provider>
  );
}
