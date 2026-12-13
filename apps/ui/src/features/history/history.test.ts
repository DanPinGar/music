import { describe, expect, it } from "vitest";
import { glossaryOfHref } from "@/features/glossary/find-terms";
import { termById } from "@/features/glossary/terms";
import { topicById } from "@/features/theory/content";
import { folded } from "@/features/theory/text";
import { packLanes } from "./history-timeline";
import {
  groupLibrarySongs,
  matchMusician,
  matchPeriod,
  matchStyle,
  musicianOfSong,
  periodOfSong,
  type SongMeta,
  styleOfSong,
} from "./match";
import { MUSICIANS, musicianById, musiciansOfPeriod, portraitUrl } from "./musicians";
import { allHistoryQuestions, allStyles, PERIODS, periodById, styleById } from "./periods";

const LANGUAGES = ["es", "en"] as const;

/** Targets of Markdown links: `[text](target)`. */
function links(text: string): string[] {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? "");
}

describe("history periods, styles and musicians", () => {
  it("have unique ids in chronological order", () => {
    const periodIds = PERIODS.map((period) => period.id);
    expect(new Set(periodIds).size).toBe(periodIds.length);
    for (let i = 1; i < PERIODS.length; i++) {
      expect(PERIODS[i]?.startYear).toBeGreaterThanOrEqual(PERIODS[i - 1]?.startYear ?? 0);
    }
    for (const period of PERIODS) expect(periodById(period.id)).toBe(period);

    const styles = allStyles();
    const styleIds = styles.map((style) => style.id);
    expect(new Set(styleIds).size).toBe(styleIds.length);
    for (const style of styles) {
      expect(style.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(styleById(style.id)).toBe(style);
      expect(periodById(style.period)).toBeDefined();
    }

    const musicianIds = MUSICIANS.map((musician) => musician.id);
    expect(new Set(musicianIds).size).toBe(musicianIds.length);
    for (let i = 1; i < MUSICIANS.length; i++) {
      expect(MUSICIANS[i]?.born).toBeGreaterThanOrEqual(MUSICIANS[i - 1]?.born ?? 0);
    }
    for (const musician of MUSICIANS) {
      expect(musician.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(musician.died).toBeGreaterThan(musician.born);
      expect(musicianById(musician.id)).toBe(musician);
      expect(periodById(musician.period)).toBeDefined();
    }
    for (const period of PERIODS) {
      expect(musiciansOfPeriod(period.id).length, period.id).toBeGreaterThanOrEqual(1);
    }
  });

  it("are written in both languages, with clean one-line descriptions", () => {
    for (const period of PERIODS) {
      for (const language of LANGUAGES) {
        expect(period.title[language].trim(), period.id).not.toBe("");
        expect(period.dates[language].trim(), period.id).not.toBe("");
        expect(period.short[language].trim(), period.id).not.toBe("");
        expect(period.short[language], `${period.id} short ends with stop`).not.toMatch(/[.:;]$/);
        expect(folded(period.short[language]), `${period.id} gives itself away`).not.toContain(
          folded(period.title[language]),
        );
        expect(period.summary[language].trim(), period.id).not.toBe("");
        expect(period.context[language].trim(), period.id).not.toBe("");
      }
      expect(period.traits.length, period.id).toBeGreaterThanOrEqual(3);
      for (const trait of period.traits) {
        for (const language of LANGUAGES) expect(trait[language].trim(), period.id).not.toBe("");
      }
    }

    for (const style of allStyles()) {
      for (const language of LANGUAGES) {
        expect(style.title[language].trim(), style.id).not.toBe("");
        expect(style.short[language].trim(), style.id).not.toBe("");
        expect(style.short[language], `${style.id} short ends with stop`).not.toMatch(/[.:;]$/);
        expect(folded(style.short[language]), `${style.id} gives itself away`).not.toContain(
          folded(style.title[language]),
        );
        expect(style.body[language].trim(), style.id).not.toBe("");
      }
    }

    for (const musician of MUSICIANS) {
      for (const language of LANGUAGES) {
        expect(musician.name[language].trim(), musician.id).not.toBe("");
        expect(musician.origin[language].trim(), musician.id).not.toBe("");
        expect(musician.short[language].trim(), musician.id).not.toBe("");
        expect(musician.short[language], `${musician.id} short ends with stop`).not.toMatch(
          /[.:;]$/,
        );
        // Never name the musician's surname inside their exam portrait.
        const surname = musician.name[language].split(" ").at(-1) ?? "";
        expect(folded(musician.short[language]), `${musician.id} names surname`).not.toContain(
          folded(surname),
        );
        expect(musician.bio[language].trim(), musician.id).not.toBe("");
      }
      expect(musician.works.length, musician.id).toBeGreaterThanOrEqual(2);
    }
  });

  it("have distinct date ranges across periods", () => {
    for (const language of LANGUAGES) {
      const dates = PERIODS.map((period) => period.dates[language]);
      expect(new Set(dates).size).toBe(dates.length);
    }
  });

  it("link only to existing theory topics, glossary terms, styles and musicians", () => {
    const checkLinks = (where: string, markdown: string) => {
      for (const target of links(markdown)) {
        const word = glossaryOfHref(target);
        if (word !== null) expect(termById(word), `${where} → ${target}`).toBeDefined();
        else expect(topicById(target.replace(/^#/, "")), `${where} → ${target}`).toBeDefined();
      }
    };

    for (const period of PERIODS) {
      for (const topic of period.topics ?? []) expect(topicById(topic), period.id).toBeDefined();
      for (const language of LANGUAGES) checkLinks(period.id, period.context[language]);
      for (const style of period.styles) {
        if (style.topic) expect(topicById(style.topic), style.id).toBeDefined();
        if (style.term) expect(termById(style.term), style.id).toBeDefined();
        for (const language of LANGUAGES) checkLinks(style.id, style.body[language]);
      }
    }

    for (const musician of MUSICIANS) {
      for (const secondary of musician.secondaryPeriods ?? []) {
        expect(periodById(secondary), musician.id).toBeDefined();
      }
      for (const styleId of musician.styles) expect(styleById(styleId), musician.id).toBeDefined();
      for (const language of LANGUAGES) checkLinks(musician.id, musician.bio[language]);
    }
  });

  it("writes valid hand-crafted history exam questions with four distinct options", () => {
    const questions = allHistoryQuestions();
    expect(questions.length).toBeGreaterThanOrEqual(14);
    for (const question of questions) {
      expect(periodById(question.period)).toBeDefined();
      if (question.style) expect(styleById(question.style)).toBeDefined();
      if (question.musician) expect(musicianById(question.musician)).toBeDefined();
      expect(question.options).toHaveLength(4);
      for (const language of LANGUAGES) {
        expect(question.prompt[language].trim()).not.toBe("");
        expect(question.explanation[language].trim()).not.toBe("");
        const texts = question.options.map((option) => option[language].trim());
        expect(texts.every(Boolean)).toBe(true);
        expect(new Set(texts).size, question.prompt.es).toBe(4);
      }
    }
  });
});

describe("matching library songs to history entries", () => {
  const REPERTOIRE: readonly (SongMeta & {
    expectedPeriod: string;
    expectedStyle: string;
    expectedMusician: string;
  })[] = [
    {
      id: "1",
      title: "Prelude and Fugue No. 1, BWV 846",
      artist: "J.S. Bach",
      year: 1722,
      movement: "Barroco",
      style: "Preludio y fuga",
      expectedPeriod: "baroque",
      expectedStyle: "prelude-and-fugue",
      expectedMusician: "js-bach",
    },
    {
      id: "2",
      title: "Aria in G Major (Goldberg Variations)",
      artist: "J.S. Bach",
      year: 1741,
      movement: "Barroco",
      style: "Aria (zarabanda)",
      expectedPeriod: "baroque",
      expectedStyle: "aria-sarabande",
      expectedMusician: "js-bach",
    },
    {
      id: "3",
      title: "Solfeggietto",
      artist: "C.P.E. Bach",
      year: 1766,
      movement: "Preclasicismo",
      style: "Estilo sensible",
      expectedPeriod: "preclassical",
      expectedStyle: "sensitive-style",
      expectedMusician: "cpe-bach",
    },
    {
      id: "4",
      title: "Rondo Alla Turca",
      artist: "Mozart",
      year: 1783,
      movement: "Clasicismo",
      style: "Rondó",
      expectedPeriod: "classical",
      expectedStyle: "rondo",
      expectedMusician: "mozart",
    },
    {
      id: "5",
      title: "Für Elise",
      artist: "Ludwig van Beethoven",
      year: 1810,
      movement: "Clasicismo",
      style: "Bagatela",
      expectedPeriod: "classical",
      expectedStyle: "bagatelle",
      expectedMusician: "beethoven",
    },
    {
      id: "6",
      title: "Nocturne Op. 9 No. 2",
      artist: "Frédéric Chopin",
      year: 1832,
      movement: "Romanticismo",
      style: "Nocturno",
      expectedPeriod: "romantic",
      expectedStyle: "nocturne",
      expectedMusician: "chopin",
    },
    {
      id: "7",
      title: "Marcha nupcial",
      artist: "Felix Mendelssohn",
      year: 1842,
      movement: "Romanticismo",
      style: "Marcha",
      expectedPeriod: "romantic",
      expectedStyle: "march",
      expectedMusician: "mendelssohn",
    },
    {
      id: "8",
      title: "Clair de Lune",
      artist: "Claude Debussy",
      year: 1890,
      movement: "Impresionismo",
      style: "Suite para piano",
      expectedPeriod: "impressionism",
      expectedStyle: "piano-suite",
      expectedMusician: "debussy",
    },
    {
      id: "9",
      title: "Prelude in C-sharp minor",
      artist: "Sergei Rachmaninoff",
      year: 1892,
      movement: "Romanticismo",
      style: "Preludio",
      expectedPeriod: "romantic",
      expectedStyle: "romantic-prelude",
      expectedMusician: "rachmaninoff",
    },
    {
      id: "10",
      title: "Por una Cabeza",
      artist: "Carlos Gardel",
      year: 1935,
      movement: "Tango",
      style: "Tango canción",
      expectedPeriod: "tango",
      expectedStyle: "tango-cancion",
      expectedMusician: "gardel",
    },
    {
      id: "11",
      title: "Passwonky",
      artist: 'Thomas "Fats" Waller',
      year: 1936,
      movement: "Jazz",
      style: "Stride",
      expectedPeriod: "jazz",
      expectedStyle: "stride",
      expectedMusician: "fats-waller",
    },
    {
      id: "12",
      title: "Dinah (Take 1)",
      artist: "Thelonious Monk",
      year: 1965,
      movement: "Jazz",
      style: "Bebop",
      expectedPeriod: "jazz",
      expectedStyle: "bebop",
      expectedMusician: "thelonious-monk",
    },
  ];

  it("matches every repertoire song to its exact period, style and musician", () => {
    for (const song of REPERTOIRE) {
      expect(periodOfSong(song)?.id, song.title).toBe(song.expectedPeriod);
      expect(styleOfSong(song)?.id, song.title).toBe(song.expectedStyle);
      expect(musicianOfSong(song)?.id, song.title).toBe(song.expectedMusician);
    }
  });

  it("distinguishes C.P.E. Bach from J.S. Bach and handles varied spellings", () => {
    expect(matchMusician("C.P.E. Bach")?.id).toBe("cpe-bach");
    expect(matchMusician("J.S. Bach")?.id).toBe("js-bach");
    expect(matchMusician("Serguéi Rajmáninov")?.id).toBe("rachmaninoff");
    expect(matchPeriod("Pre-Classical")?.id).toBe("preclassical");
    expect(matchStyle("Stride Piano")?.id).toBe("stride");
  });

  it("groups songs chronologically by period, style and musician", () => {
    const grouped = groupLibrarySongs([...REPERTOIRE].reverse(), "es");
    expect(grouped.byPeriod.get("baroque")?.map((song) => song.id)).toEqual(["1", "2"]);
    expect(grouped.byPeriod.get("romantic")?.map((song) => song.id)).toEqual(["6", "7", "9"]);
    expect(grouped.byMusician.get("js-bach")?.map((song) => song.id)).toEqual(["1", "2"]);
    expect(grouped.byStyle.get("stride")?.map((song) => song.id)).toEqual(["11"]);
  });

  it("builds portrait URLs for every musician and packs overlapping timeline spans cleanly", () => {
    for (const musician of MUSICIANS) {
      expect(portraitUrl(musician)).toMatch(new RegExp(`musicians/${musician.id}\\.jpg$`));
      expect(musician.shortName.trim(), musician.id).not.toBe("");
      expect(musician.portraitPosition.trim(), musician.id).not.toBe("");
    }

    const packed = packLanes(
      [
        { item: "a", start: 0, end: 30 },
        { item: "b", start: 10, end: 40 },
        { item: "c", start: 35, end: 60 },
      ],
      1,
    );
    expect(packed.lanes).toBe(2);
    expect(packed.placed.find((p) => p.item === "a")?.lane).toBe(0);
    expect(packed.placed.find((p) => p.item === "b")?.lane).toBe(1);
    expect(packed.placed.find((p) => p.item === "c")?.lane).toBe(0);
  });
});
