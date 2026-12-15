import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Heart } from "lucide-react";
import {
  CategoryTile,
  InfoBanner,
  PhotoPlaceholder,
  QuickTile,
  SearchField,
  SectionHeader,
  TerminCard,
  TrainingCard,
} from "../components/ui";
import { T } from "../data/content";
import { useKategorien } from "../hooks/useKategorien";
import { useHomeTrainings } from "../hooks/useContent";
import { useName } from "../lib/profil";

// Vorgabe, solange im Admin nichts eigenes gespeichert ist
const standardQuickTiles = [
  { to: "/bereich/rezepte", label: "Team\u00ADkochshow", icon: "ChefHat" },
  { to: "/bereich/team-termine", label: "Team-Termine", icon: "CalendarDays" },
  { to: "/bereich/rezepte", label: "Rezepte", icon: "BookOpen" },
  { to: "/bereich/kataloge", label: "Kataloge", icon: "ShoppingBag" },
  { to: "/bereich/aktuelles", label: "Aktuelles aus dem Monat", icon: "Sparkles" },
  { to: "/bereich/social-media", label: "Zum Verschicken", icon: "Send" },
  { to: "/favoriten", label: "Favoriten", icon: "Heart" },
  { to: "/bereich/teamaufbau", label: "Team", icon: "Users" },
];

export default function HomePage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const { haupt, schnellzugriffe, termine, banner } = useKategorien();
  const name = useName();

  // Im Admin gepflegte Termine haben Vorrang. Vergangene fallen raus.
  const heute = new Date();
  heute.setHours(0, 0, 0, 0);
  const kommendeTermine = termine
    .filter((t) => new Date(t.datum + "T12:00:00") >= heute)
    .slice(0, 3);
  const quickTiles =
    schnellzugriffe && schnellzugriffe.length > 0
      ? schnellzugriffe
      : standardQuickTiles;
  const homeTrainings = useHomeTrainings();

  const goSearch = () => {
    navigate("/suche" + (query.trim() ? "?q=" + encodeURIComponent(query) : ""));
  };

  return (
    <div className="space-y-7">
      {/* Hero */}
      <section className="flex items-start gap-3">
        <div className="min-w-0 flex-1 pt-1">
          {name ? (
            <p className="mb-1 truncate text-[13px] font-medium uppercase tracking-[0.08em] text-taupe-600">
              {"Hallo " + name}
            </p>
          ) : null}
          <h1 className="serif text-[34px] font-semibold leading-[1.04] text-ink sm:text-[42px]">
            {T.heroTitle}
          </h1>
          <p className="mt-2 flex items-center gap-1.5 text-[15px] leading-snug text-ink-soft">
            {T.heroSub}
            <Heart className="h-4 w-4 shrink-0 text-taupe-400" strokeWidth={1.6} />
          </p>
        </div>
        <PhotoPlaceholder
          theme="team"
          className="h-32 w-28 shrink-0 sm:h-44 sm:w-52"
        />
      </section>

      {/* Suche */}
      <SearchField value={query} onChange={setQuery} onSubmit={goSearch} />

      {/* Kommende Teamschulungen - nur wenn etwas ansteht */}
      {kommendeTermine.length > 0 || homeTrainings.length > 0 ? (
      <section>
        <SectionHeader title={T.upcomingTrainings} linkTo="/bereich/schulungen" />
        <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
          {kommendeTermine.length > 0
            ? kommendeTermine.map((t) => (
                <TerminCard key={t.id} termin={t} />
              ))
            : homeTrainings.map((item) => (
                <TrainingCard key={item.id} item={item} />
              ))}
        </div>
        <div className="mt-3 flex justify-center gap-1.5 sm:hidden">
          {(kommendeTermine.length > 0 ? kommendeTermine : homeTrainings).map((_, i) => (
            <span
              key={i}
              className={
                "h-1.5 rounded-full transition-all " +
                (i === 0 ? "w-5 bg-taupe-500" : "w-1.5 bg-greige-300")
              }
            />
          ))}
        </div>
      </section>
      ) : null}

      {/* Schnellzugriff */}
      <section>
        <SectionHeader title={T.quick} />
        <div className="grid grid-cols-4 gap-3">
          {quickTiles.map((q, i) => (
            <QuickTile key={q.to + "-" + i} {...q} />
          ))}
        </div>
      </section>

      {/* Info-Banner - im Admin aenderbar, dort auch ganz abschaltbar */}
      {banner?.aus ? null : (
        <InfoBanner
          title={banner ? banner.titel : T.bannerTitle}
          text={banner ? banner.text : T.bannerText}
          cta={banner ? banner.knopf : T.bannerCta}
          to={banner ? banner.ziel : "/bereich/aktuelles"}
        />
      )}

      {/* Alle Bereiche */}
      <section>
        <SectionHeader title={T.allAreas} linkTo="/bereich/aktuelles" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {haupt.map((c) => (
            <CategoryTile key={c.slug} slug={c.slug} title={c.title} icon={c.icon} />
          ))}
        </div>
      </section>
    </div>
  );
}
