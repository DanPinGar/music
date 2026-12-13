/**
 * Musical periods, their historical context, and the styles and forms within them, written by
 * hand in both languages. The History tab displays them in chronological order alongside the
 * user's songs, and the Exams tab asks about their context, dates, styles and biographies.
 */

import { md, type Text, tx } from "@/features/theory/text";

export type PeriodId =
  | "baroque"
  | "preclassical"
  | "classical"
  | "romantic"
  | "impressionism"
  | "tango"
  | "jazz";

/** A question written by hand about a period, style or musician (first option is right). */
export interface HistoryQuestion {
  readonly period: PeriodId;
  readonly style?: string;
  readonly musician?: string;
  readonly prompt: Text;
  readonly options: readonly Text[];
  readonly explanation: Text;
}

/** A musical style or form within a period. */
export interface StyleEntry {
  /** Lowercase letters and hyphens: "prelude-and-fugue", "stride". */
  readonly id: string;
  readonly period: PeriodId;
  readonly title: Text;
  /** Alternative names matching a video's `style` field (case and accents ignored). */
  readonly aliases: readonly string[];
  /** One-line description that never names the style itself (used as an exam option). */
  readonly short: Text;
  /** Markdown: `[text](#topic.id)` links to Theory, `[text](#glossary/id)` to Glossary. */
  readonly body: Text;
  /** Related Glossary entry id, if any. */
  readonly term?: string;
  /** Related Theory topic id, if any. */
  readonly topic?: string;
}

/** Visual accent classes for a period on the timeline and index cards. */
export interface PeriodStyle {
  readonly bar: string;
  readonly dot: string;
  readonly ring: string;
  readonly badge: string;
}

export const PERIOD_STYLES: Readonly<Record<PeriodId, PeriodStyle>> = {
  baroque: {
    bar: "border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25",
    dot: "bg-amber-400",
    ring: "ring-amber-400/60",
    badge: "border-amber-400/35 bg-amber-500/10 text-amber-200",
  },
  preclassical: {
    bar: "border-orange-400/45 bg-orange-500/15 text-orange-200 hover:bg-orange-500/25",
    dot: "bg-orange-400",
    ring: "ring-orange-400/60",
    badge: "border-orange-400/35 bg-orange-500/10 text-orange-200",
  },
  classical: {
    bar: "border-sky-400/45 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25",
    dot: "bg-sky-400",
    ring: "ring-sky-400/60",
    badge: "border-sky-400/35 bg-sky-500/10 text-sky-200",
  },
  romantic: {
    bar: "border-rose-400/45 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25",
    dot: "bg-rose-400",
    ring: "ring-rose-400/60",
    badge: "border-rose-400/35 bg-rose-500/10 text-rose-200",
  },
  impressionism: {
    bar: "border-violet-400/45 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25",
    dot: "bg-violet-400",
    ring: "ring-violet-400/60",
    badge: "border-violet-400/35 bg-violet-500/10 text-violet-200",
  },
  tango: {
    bar: "border-fuchsia-400/45 bg-fuchsia-500/15 text-fuchsia-200 hover:bg-fuchsia-500/25",
    dot: "bg-fuchsia-400",
    ring: "ring-fuchsia-400/60",
    badge: "border-fuchsia-400/35 bg-fuchsia-500/10 text-fuchsia-200",
  },
  jazz: {
    bar: "border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25",
    dot: "bg-emerald-400",
    ring: "ring-emerald-400/60",
    badge: "border-emerald-400/35 bg-emerald-500/10 text-emerald-200",
  },
};

/** A historical period or artistic movement, with its context and styles. */
export interface Period {
  readonly id: PeriodId;
  readonly title: Text;
  /** Approximate chronological span, shown beside the heading and asked in exams. */
  readonly dates: Text;
  /** Approximate start year, for chronological ordering and the timeline. */
  readonly startYear: number;
  /** Approximate end year, or `null` when the movement continues to the present. */
  readonly endYear: number | null;
  /** Alternative names matching a video's `movement` field (case and accents ignored). */
  readonly aliases: readonly string[];
  /** One-line characterisation that never names the period itself (used in exams). */
  readonly short: Text;
  /** Short subtitle under the period's heading. */
  readonly summary: Text;
  /** Historical, social, instrumental and musical context, in Markdown. */
  readonly context: Text;
  /** Key musical hallmarks of the period. */
  readonly traits: readonly Text[];
  /** Styles and forms that belong to this period. */
  readonly styles: readonly StyleEntry[];
  /** Theory topics that connect directly to this period. */
  readonly topics?: readonly string[];
  /** Hand-written exam questions for this period and its musicians. */
  readonly questions: readonly HistoryQuestion[];
}

export const PERIODS: readonly Period[] = [
  {
    id: "baroque",
    title: tx("Barroco", "Baroque"),
    dates: tx("c. 1600–1750", "c. 1600–1750"),
    startYear: 1600,
    endYear: 1750,
    aliases: ["barroco", "baroque"],
    short: tx(
      "Época del bajo continuo, la consolidación tonal y el auge del contrapunto polifónico en el clave y el órgano",
      "Era of basso continuo, the consolidation of tonality, and the height of polyphonic counterpoint on harpsichord and organ",
    ),
    summary: tx(
      "De la ópera temprana a la muerte de J. S. Bach: tonalidad, contrapunto y el arte del teclado antes del piano.",
      "From early opera to the death of J. S. Bach: tonality, counterpoint, and keyboard art before the piano.",
    ),
    context: tx(
      md`
        El Barroco abarca desde el nacimiento de la ópera hacia 1600 hasta la muerte de Johann
        Sebastian Bach en 1750. En las cortes absolutistas, las capillas principescas y las
        iglesias luteranas, la música deja atrás el sistema modal renacentista para asentarse en
        la **tonalidad mayor y menor**, sostenida por el **bajo continuo** y por afinaciones
        temperadas que permiten recorrer todas las tonalidades.

        En el teclado dominan el **clave** (de cuerda pulsada, con brillo incisivo pero sin
        gradación dinámica según la fuerza del dedo), el **clavicordio** (íntimo y capaz de
        pequeños matices) y el **órgano**. El pianoforte recién inventado por Bartolomeo
        Cristofori hacia 1700 es todavía una rareza. Una obra barroca suele sostener un solo
        «afecto» o carácter de principio a fin, impulsada por un ritmo motor regular y por el
        entretejido de voces independientes en [contrapunto](#glossary/counterpoint).
      `,
      md`
        The Baroque runs from the birth of opera around 1600 to the death of Johann Sebastian
        Bach in 1750. In absolutist courts, princely chapels and Lutheran churches, music moved
        beyond Renaissance modality into **major–minor tonality**, anchored by **basso continuo**
        and well-tempered tunings that opened all twenty-four keys.

        Keyboards meant the **harpsichord** (plucked strings with crisp brilliance, but no touch
        dynamics), the **clavichord** (quiet and subtly expressive) and the **organ**; Bartolomeo
        Cristofori's newly invented fortepiano (c. 1700) was still a rarity. A Baroque piece
        usually sustains a single mood or *affekt* from start to finish, propelled by steady
        motor rhythm and interwoven independent voices in [counterpoint](#glossary/counterpoint).
      `,
    ),
    traits: [
      tx("Tonalidad mayor/menor y bajo continuo", "Major–minor tonality and basso continuo"),
      tx("Contrapunto imitativo y polifonía", "Imitative counterpoint and polyphony"),
      tx(
        "Clave, clavicordio y órgano (dinámica en terrazas)",
        "Harpsichord, clavichord and organ (terraced dynamics)",
      ),
      tx("Unidad de afecto y pulso motor constante", "Single affekt and continuous motor rhythm"),
    ],
    topics: ["form.fugue", "voices.intro"],
    styles: [
      {
        id: "prelude-and-fugue",
        period: "baroque",
        title: tx("Preludio y fuga", "Prelude and fugue"),
        aliases: ["preludio y fuga", "prelude and fugue", "prelude & fugue"],
        short: tx(
          "Pareja barroca de una pieza introductoria libre o arpegiada seguida de una composición polifónica imitativa sobre un sujeto",
          "A Baroque pairing of a free or arpeggiated opening piece with a strict imitative polyphonic work on a subject",
        ),
        body: tx(
          md`
            El díptico de **preludio y fuga** une dos caras complementarias del teclado barroco.
            El [preludio](#glossary/prelude) nace de la improvisación con que organistas y
            clavecinistas probaban la afinación y asentaban la tonalidad —a menudo desplegando
            una armonía continua en [arpegios](#glossary/arpeggio) o figuras constantes—. La
            [fuga](#glossary/fugue) responde con la arquitectura más exigente de la
            [polifonía](#glossary/polyphony): un [sujeto](#glossary/subject) entra voz a voz por
            imitación y regresa en distintas tonalidades hasta coronarse en un
            [stretto](#glossary/stretto) o sobre un pedal final.

            En *El clave bien temperado* (1722 y 1742), Bach elevó la pareja a compendio de las
            veinticuatro tonalidades mayores y menores.
          `,
          md`
            The **prelude and fugue** pairs two complementary sides of Baroque keyboard art. The
            [prelude](#glossary/prelude) grew out of the improvised warm-up used to test tuning
            and establish the key—often unfolding continuous harmony through
            [arpeggios](#glossary/arpeggio) or steady figuration. The [fugue](#glossary/fugue)
            answers with the strictest architecture of [polyphony](#glossary/polyphony): a
            [subject](#glossary/subject) enters voice by voice in imitation and returns across
            keys, building toward [stretto](#glossary/stretto) or a closing pedal point.

            In *The Well-Tempered Clavier* (1722 and 1742), Bach turned this pairing into a
            compendium of all twenty-four major and minor keys.
          `,
        ),
        term: "fugue",
        topic: "form.fugue",
      },
      {
        id: "aria-sarabande",
        period: "baroque",
        title: tx("Aria (zarabanda)", "Aria (sarabande)"),
        aliases: ["aria (zarabanda)", "aria (sarabande)", "aria", "zarabanda", "sarabande"],
        short: tx(
          "Melodía instrumental cantabile y muy ornamentada escrita sobre el ritmo lento en compás ternario de una danza noble",
          "An ornate, singing instrumental melody set over the slow triple-meter rhythm of a stately court dance",
        ),
        body: tx(
          md`
            En el teclado barroco, un [aria](#glossary/aria) no necesita voz cantada: designa una
            pieza melódica de carácter vocal, rica en [adornos](#glossary/ornament) escritos a la
            manera francesa. Cuando adopta el molde de la [zarabanda](#glossary/sarabande) —danza
            lenta en 3/4 con énfasis expresivo en el segundo tiempo—, combina serenidad y nobleza.

            Su estructura binaria en dos mitades repetidas y su línea de bajo armónicamente clara
            la convierten en la base ideal para un gran ciclo de
            [variaciones](#glossary/variations), como el *Aria* que abre y cierra las
            *Variaciones Goldberg* (BWV 988).
          `,
          md`
            At the Baroque keyboard, an [aria](#glossary/aria) needs no singer: it denotes a
            lyrical, vocal-style piece richly decorated with French-style
            [ornaments](#glossary/ornament). Cast as a [sarabande](#glossary/sarabande)—a slow
            dance in 3/4 with characteristic weight on the second beat—it joins poise with
            intensity.

            Its balanced binary form and clear harmonic bass line made it an ideal foundation for
            a monumental set of [variations](#glossary/variations), as in the *Aria* that opens
            and closes the *Goldberg Variations* (BWV 988).
          `,
        ),
        term: "sarabande",
        topic: "form.sections",
      },
    ],
    questions: [
      {
        period: "baroque",
        style: "prelude-and-fugue",
        musician: "js-bach",
        prompt: tx(
          "¿Qué demostró J. S. Bach con los dos libros de *El clave bien temperado* (1722 y 1742)?",
          "What did J. S. Bach demonstrate with the two books of *The Well-Tempered Clavier* (1722 and 1742)?",
        ),
        options: [
          tx(
            "Que una afinación bien temperada permitía tocar y componer en las 24 tonalidades mayores y menores",
            "That a well-tempered tuning made it possible to play and compose in all 24 major and minor keys",
          ),
          tx(
            "Que el piano moderno con pedales podía sustituir a toda una orquesta sinfónica",
            "That the modern pedal piano could replace a full symphony orchestra",
          ),
          tx(
            "Que el contrapunto debía abandonarse en favor de melodías con bajo de Alberti",
            "That counterpoint should be abandoned in favor of melodies with Alberti bass",
          ),
          tx(
            "Que la forma sonata clásica requería siempre tres movimientos contrastantes",
            "That Classical sonata form always required three contrasting movements",
          ),
        ],
        explanation: tx(
          "Cada libro recorre en orden cromático las 12 tonalidades mayores y las 12 menores con un preludio y una fuga en cada una, mostrando las posibilidades de las afinaciones bien temperadas frente al mesotónico tradicional.",
          "Each book walks chromatically through all 12 major and 12 minor keys with a prelude and fugue in each, proving the reach of well-tempered tunings over traditional meantone.",
        ),
      },
      {
        period: "baroque",
        musician: "js-bach",
        prompt: tx(
          "¿Para qué instrumentos de teclado escribió principalmente J. S. Bach?",
          "Which keyboard instruments did J. S. Bach mainly write for?",
        ),
        options: [
          tx("Clave, clavicordio y órgano", "Harpsichord, clavichord and organ"),
          tx("Piano de cola moderno con bastidor de hierro", "Modern iron-frame grand piano"),
          tx("Bandoneón y piano vertical", "Bandoneon and upright piano"),
          tx("Sintetizador y órgano Hammond", "Synthesizer and Hammond organ"),
        ],
        explanation: tx(
          "En tiempos de Bach el pianoforte era aún un invento reciente; sus obras de teclado se concibieron para clave, clavicordio y órgano, aunque hoy sean pilares del repertorio pianístico.",
          "In Bach's lifetime the fortepiano was still a new invention; his keyboard works were conceived for harpsichord, clavichord and organ, even though they anchor the modern piano repertoire.",
        ),
      },
      {
        period: "baroque",
        style: "aria-sarabande",
        prompt: tx(
          "¿Qué rasgo rítmico distingue tradicionalmente a la zarabanda barroca?",
          "Which rhythmic trait traditionally distinguishes the Baroque sarabande?",
        ),
        options: [
          tx(
            "Compás ternario lento con énfasis o prolongación en el segundo tiempo",
            "Slow triple meter with emphasis or lengthening on the second beat",
          ),
          tx(
            "Salto constante de la mano izquierda entre bajo en 1 y 3 y acorde en 2 y 4",
            "Constant left-hand leaps between bass on beats 1 and 3 and chords on 2 and 4",
          ),
          tx(
            "Compás rápido de 6/8 basado en tresillos continuos de semicorchea",
            "Fast 6/8 meter built on continuous sixteenth-note triplets",
          ),
          tx(
            "Ritmo de marcha militar en 2/4 con corcheas con puntillo",
            "Military march rhythm in 2/4 with dotted eighth notes",
          ),
        ],
        explanation: tx(
          "La zarabanda francesa del Barroco se mueve despacio en 3/4 y suele acentuar o adornar el segundo tiempo del compás, como ocurre en el *Aria* de las *Variaciones Goldberg*.",
          "The Baroque French sarabande moves slowly in 3/4 and characteristically stresses or ornaments the second beat, as in the *Aria* of the *Goldberg Variations*.",
        ),
      },
    ],
  },
  {
    id: "preclassical",
    title: tx("Preclasicismo", "Pre-Classical"),
    dates: tx("c. 1730–1775", "c. 1730–1775"),
    startYear: 1730,
    endYear: 1775,
    aliases: ["preclasicismo", "preclassical", "pre-classical", "galante", "galant", "rococo"],
    short: tx(
      "Puente entre el Barroco y el Clasicismo marcado por el estilo galante, la expresión cambiante y el primer auge del fortepiano",
      "Bridge between Baroque and Classical eras marked by the galant style, shifting emotion, and the early rise of the fortepiano",
    ),
    summary: tx(
      "Entre el Barroco tardío y la Viena de Haydn y Mozart: claridad galante, emoción súbita y el nacimiento del lenguaje clásico.",
      "Between the late Baroque and Haydn and Mozart's Vienna: galant clarity, sudden emotion, and the birth of the Classical idiom.",
    ),
    context: tx(
      md`
        Entre 1730 y 1775 —mientras el viejo J. S. Bach seguía escribiendo fugas en Leipzig— una
        generación más joven, encabezada por sus propios hijos, buscó un lenguaje más directo y
        cercano al ideal de la **Ilustración**. El tejido contrapuntístico denso cede paso a
        frases más breves, a una melodía protagonista y a cambios armónicos más espaciados.

        Dos corrientes conviven en este periodo: el **estilo galante**, elegante, luminoso y
        cortesano, y en el norte de Alemania el **estilo sensible** (*Empfindsamkeit*), que
        reclama intensidad emocional, contrastes bruscos y espontaneidad. El **clavicordio** y
        los primeros **fortepianos** permiten ahora graduar el volumen con el toque del dedo, y
        en las sonatas de estos años se forja la arquitectura que culminará en la
        [forma sonata](#glossary/sonata-form) clásica.
      `,
      md`
        Between 1730 and 1775—while the aging J. S. Bach was still writing fugues in Leipzig—a
        younger generation, led by his own sons, sought a more direct language aligned with the
        **Enlightenment**. Dense contrapuntal webs gave way to shorter phrases, a leading melody,
        and a slower harmonic pace.

        Two currents ran side by side: the poised, courtly **galant style**, and in northern
        Germany the **sensitive style** (*Empfindsamkeit*), which prized raw feeling, sudden
        contrasts and spontaneity. The **clavichord** and early **fortepianos** now allowed
        finger-controlled dynamics, and the sonatas of these decades forged the blueprint of
        Classical [sonata form](#glossary/sonata-form).
      `,
    ),
    traits: [
      tx(
        "Transición del contrapunto barroco a la melodía acompañada",
        "Transition from Baroque counterpoint to accompanied melody",
      ),
      tx(
        "Estilo galante (claridad) y estilo sensible (emoción súbita)",
        "Galant style (clarity) and Empfindsamkeit (sudden emotion)",
      ),
      tx(
        "Auge del clavicordio y del primer fortepiano",
        "Rise of the clavichord and early fortepiano",
      ),
      tx(
        "Formación de la frase periódica y la forma sonata",
        "Formation of periodic phrasing and sonata form",
      ),
    ],
    topics: ["form.phrase", "form.sections"],
    styles: [
      {
        id: "sensitive-style",
        period: "preclassical",
        title: tx("Estilo sensible", "Sensitive style"),
        aliases: [
          "estilo sensible",
          "empfindsamer stil",
          "empfindsamkeit",
          "sensitive style",
          "galante",
          "estilo galante",
        ],
        short: tx(
          "Corriente alemana del siglo XVIII que busca conmover con giros armónicos inesperados, pausas dramáticas y cambios rápidos de afecto",
          "An 18th-century German style aiming to move the listener through unexpected harmonic turns, dramatic pauses, and rapid shifts of mood",
        ),
        body: tx(
          md`
            El **estilo sensible** (*Empfindsamer Stil*) florece en Berlín y el norte de Alemania
            hacia mediados del siglo XVIII, con C. P. E. Bach como su voz más personal. Frente a
            la unidad de afecto barroca, una misma pieza puede pasar en pocos compases de la
            ternura al arrebato: abundan los silencios súbitos, los «suspiros» descendentes, las
            modulaciones sorpresivas y los pasajes en [moto perpetuo](#glossary/moto-perpetuo)
            cargados de tensión.

            Su estética se apoya en la capacidad del clavicordio y del fortepiano para matizar
            cada nota y anticipa tanto el movimiento literario *Sturm und Drang* como el
            temperamento dramático del Romanticismo.
          `,
          md`
            The **sensitive style** (*Empfindsamer Stil*) flourished in Berlin and northern
            Germany in the mid-18th century, with C. P. E. Bach as its most personal voice.
            Breaking the Baroque rule of a single mood per piece, a work could shift within bars
            from tenderness to outburst, using abrupt silences, sighing figures, surprise
            modulations and tense [moto perpetuo](#glossary/moto-perpetuo) runs.

            Built around the touch-sensitive nuances of the clavichord and early fortepiano, it
            foreshadowed both *Sturm und Drang* and Romantic emotional immediacy.
          `,
        ),
        topic: "form.phrase",
      },
    ],
    questions: [
      {
        period: "preclassical",
        style: "sensitive-style",
        musician: "cpe-bach",
        prompt: tx(
          "¿En qué rompe el *estilo sensible* (Empfindsamer Stil) respecto a la estética barroca?",
          "How does the *sensitive style* (Empfindsamer Stil) break with Baroque aesthetics?",
        ),
        options: [
          tx(
            "Admite cambios rápidos de emoción y giros inesperados dentro de una misma pieza",
            "It embraces rapid shifts of mood and unexpected turns within a single piece",
          ),
          tx(
            "Obliga a escribir siempre a cuatro voces estrictas en forma de fuga",
            "It requires strict four-voice fugal writing throughout",
          ),
          tx(
            "Elimina los contrastes dinámicos para imitar el sonido uniforme del órgano",
            "It removes dynamic contrasts to imitate the uniform sound of the organ",
          ),
          tx(
            "Sustituye la tonalidad mayor y menor por la escala de tonos enteros",
            "It replaces major–minor tonality with the whole-tone scale",
          ),
        ],
        explanation: tx(
          "Mientras una pieza barroca suele sostener un solo afecto, el estilo sensible encabezado por C. P. E. Bach cultiva la emoción íntima, los silencios expresivos y los contrastes súbitos.",
          "Whereas a Baroque piece typically maintains a single affekt, the sensitive style led by C. P. E. Bach prizes intimate emotion, expressive silences and sudden contrasts.",
        ),
      },
      {
        period: "preclassical",
        musician: "cpe-bach",
        prompt: tx(
          "¿Por qué fue tan influyente Carl Philipp Emanuel Bach en Haydn, Mozart y Beethoven?",
          "Why was Carl Philipp Emanuel Bach so influential on Haydn, Mozart and Beethoven?",
        ),
        options: [
          tx(
            "Por sus sonatas expresivas y su tratado sobre la técnica e interpretación en el teclado",
            "Through his expressive sonatas and his treatise on keyboard technique and performance",
          ),
          tx(
            "Porque inventó el piano moderno de bastidor de hierro en Viena",
            "Because he invented the modern iron-frame piano in Vienna",
          ),
          tx(
            "Porque recopiló los primeros estándares de jazz en Nueva York",
            "Because he collected the earliest jazz standards in New York",
          ),
          tx(
            "Porque fue el primer compositor en utilizar orquestas sinfónicas de cien músicos",
            "Because he was the first composer to write for hundred-piece symphony orchestras",
          ),
        ],
        explanation: tx(
          "Su tratado *Ensayo sobre el verdadero arte de tocar los instrumentos de teclado* (1753–1762) y sus sonatas marcaron el paso del Barroco al Clasicismo; Mozart dijo de él: «Él es el padre, nosotros los hijos».",
          "His *Essay on the True Art of Playing Keyboard Instruments* (1753–1762) and sonatas bridged Baroque and Classical music; Mozart famously called him “the father; we are the children.”",
        ),
      },
    ],
  },
  {
    id: "classical",
    title: tx("Clasicismo", "Classical"),
    dates: tx("c. 1750–1820", "c. 1750–1820"),
    startYear: 1750,
    endYear: 1820,
    aliases: ["clasicismo", "classical", "classicism", "clasico", "clásico"],
    short: tx(
      "Equilibrio formal de la Escuela de Viena, frases simétricas, forma sonata y triunfo del fortepiano",
      "Formal balance of the Viennese School, symmetrical phrases, sonata form, and the triumph of the fortepiano",
    ),
    summary: tx(
      "La Escuela de Viena (Haydn, Mozart y Beethoven): proporción, contraste temático y el triunfo definitivo del piano.",
      "The Viennese School (Haydn, Mozart and Beethoven): proportion, thematic contrast, and the decisive rise of the piano.",
    ),
    context: tx(
      md`
        El Clasicismo musical —centrado en Viena entre mediados del siglo XVIII y hacia 1820—
        coincide con el apogeo de la Ilustración, el crecimiento de la burguesía urbana y el paso
        del músico sirviente cortesano al artista independiente. Los conciertos públicos por
        suscripción y la imprenta musical crean un público amplio que valora la claridad, el
        ingenio y el equilibrio entre tensión y reposo.

        El **fortepiano** reemplaza al clave en salones y salas: su mecanismo de macillos da
        pleno protagonismo a la [homofonía](#glossary/homophony) (melodía clara sobre
        acompañamientos ligeros como el [bajo de Alberti](#glossary/alberti-bass)). Las
        [frases](#form.phrase) se organizan en períodos simétricos y la
        [forma sonata](#glossary/sonata-form) convierte la oposición entre tonalidades —tónica
        frente a dominante o relativa mayor— en un auténtico drama instrumental.
      `,
      md`
        The Classical era—centered in Vienna from the mid-18th century to around 1820—coincided
        with the high Enlightenment, an expanding urban middle class, and the musician's shift
        from court servant to independent artist. Public subscription concerts and music
        publishing built a broad audience that prized clarity, wit, and balanced drama.

        The **fortepiano** displaced the harpsichord in salons and concert rooms: its hammer
        action favored [homophony](#glossary/homophony) (singing melody over light
        accompaniments like [Alberti bass](#glossary/alberti-bass)). [Phrases](#form.phrase)
        settled into symmetrical periods, and [sonata form](#glossary/sonata-form) turned key
        contrast—tonic against dominant or relative major—into instrumental drama.
      `,
    ),
    traits: [
      tx(
        "Equilibrio formal, claridad y frases periódicas simétricas",
        "Formal balance, clarity and symmetrical periodic phrases",
      ),
      tx(
        "Melodía acompañada (homofonía y bajo de Alberti)",
        "Accompanied melody (homophony and Alberti bass)",
      ),
      tx(
        "Consolidación del fortepiano y de la forma sonata",
        "Consolidation of the fortepiano and sonata form",
      ),
      tx(
        "Contraste temático y tonal como eje del drama musical",
        "Thematic and tonal contrast driving musical drama",
      ),
    ],
    topics: ["form.phrase", "form.sections", "cadences.authentic"],
    styles: [
      {
        id: "rondo",
        period: "classical",
        title: tx("Rondó", "Rondo"),
        aliases: ["rondo", "rondó", "rondo alla turca", "rondó alla turca"],
        short: tx(
          "Forma basada en un estribillo principal que regresa periódicamente alternado con episodios contrastantes",
          "A form built around a recurring main refrain alternating with contrasting episodes",
        ),
        body: tx(
          md`
            El [rondó](#glossary/rondo) clásico (ABACA o ABACABA) organiza la música alrededor
            de un estribillo pegadizo que vuelve siempre en la tonalidad principal, intercalado
            con coplas o episodios en tonalidades vecinas. Por su carácter vivo y transparente era
            la forma predilecta para cerrar sonatas y conciertos.

            En la Viena de Mozart convivía con la moda «a la turca» (*alla turca*), que evocaba
            el estrépito festivo de las bandas militares jenízaras otomanas mediante bajos
            percusivos, apoyaturas punzantes y octavas brillantes.
          `,
          md`
            The Classical [rondo](#glossary/rondo) (ABACA or ABACABA) anchors a movement
            around a catchy refrain returning in the home key, separated by contrasting episodes
            in related keys. Light and spirited, it became the favorite finale of Classical
            sonatas and concertos.

            In Mozart's Vienna it often met the vogue for *alla turca* exoticism, imitating
            Ottoman janissary military bands with percussive basses, crisp grace notes and
            brilliant octaves.
          `,
        ),
        term: "rondo",
        topic: "form.sections",
      },
      {
        id: "bagatelle",
        period: "classical",
        title: tx("Bagatela", "Bagatelle"),
        aliases: ["bagatela", "bagatelle"],
        short: tx(
          "Pieza breve y ligera para piano que concentra ingenio motívico y carácter en una forma pequeña",
          "A short, unpretentious piano piece that packs motivic wit and character into a small form",
        ),
        body: tx(
          md`
            El término francés *bagatelle* («nimiedad» o «pequeñez») fue empleado por Couperin y
            convertido por Beethoven en un género propio para piano. Bajo una superficie breve y
            accesible —a menudo en forma ternaria o de rondó corto—, la
            [bagatela](#glossary/bagatelle) permite experimentar con contrastes repentinos,
            motivos mínimos y gestos íntimos sin el aparato de una gran sonata.

            En piezas como *Para Elisa* (1810), el formato modesto se abre ya hacia la pieza de
            carácter del siglo XIX.
          `,
          md`
            The French word *bagatelle* ("trifle") was used by Couperin and turned by Beethoven
            into a signature piano genre. Beneath a brief, approachable surface—often ternary or
            short rondo form—the [bagatelle](#glossary/bagatelle) offered a workshop for sudden
            contrasts, tight motivic economy and intimate expression without the apparatus of a
            full sonata.

            In pieces like *Für Elise* (1810), this modest frame already points toward the
            19th-century character piece.
          `,
        ),
        term: "bagatelle",
        topic: "form.sections",
      },
    ],
    questions: [
      {
        period: "classical",
        style: "rondo",
        musician: "mozart",
        prompt: tx(
          "¿A qué alude el sobrenombre «alla turca» del rondó final de la *Sonata K. 331* de Mozart?",
          "What does the nickname “alla turca” in the finale of Mozart's *Sonata K. 331* refer to?",
        ),
        options: [
          tx(
            "A la moda vienesa de imitar las bandas militares jenízaras otomanas",
            "To the Viennese fashion of imitating Ottoman janissary military bands",
          ),
          tx(
            "A una danza cortesana nacida en París durante el Barroco temprano",
            "To a courtly dance born in Paris during the early Baroque",
          ),
          tx(
            "A una escala pentatónica que Mozart escuchó en la Exposición Universal",
            "To a pentatonic scale Mozart heard at the World's Fair",
          ),
          tx(
            "Al nombre de la familia noble que encargó la sonata en Salzburgo",
            "To the noble family who commissioned the sonata in Salzburg",
          ),
        ],
        explanation: tx(
          "A finales del siglo XVIII las bandas militares turcas (jenízaros, con bombos, platillos y triángulos) fascinaban a Viena; Mozart evoca esa sonoridad percusiva en el teclado.",
          "In late 18th-century Vienna, Turkish janissary military bands (with bass drums, cymbals and triangles) were wildly fashionable; Mozart evokes their percussive flair at the keyboard.",
        ),
      },
      {
        period: "classical",
        musician: "beethoven",
        prompt: tx(
          "¿Qué papel histórico ocupa Ludwig van Beethoven entre los siglos XVIII y XIX?",
          "What historical role does Ludwig van Beethoven occupy between the 18th and 19th centuries?",
        ),
        options: [
          tx(
            "Es el gran puente que lleva las formas clásicas hacia la intensidad expresiva del Romanticismo",
            "He is the pivotal bridge carrying Classical forms into the expressive intensity of Romanticism",
          ),
          tx(
            "Fue el último maestro del bajo continuo y la fuga barroca para clave",
            "He was the last master of basso continuo and Baroque harpsichord fugue",
          ),
          tx(
            "Inauguró el impresionismo francés junto a Claude Debussy en París",
            "He launched French Impressionism alongside Claude Debussy in Paris",
          ),
          tx(
            "Abandonó la música instrumental para dedicarse exclusivamente a la ópera italiana",
            "He abandoned instrumental music to devote himself solely to Italian opera",
          ),
        ],
        explanation: tx(
          "Formado en la tradición vienesa de Haydn y Mozart, Beethoven ensanchó la sonata, la sinfonía y el rango sonoro del piano hasta abrir de par en par la puerta al Romanticismo.",
          "Trained in the Viennese tradition of Haydn and Mozart, Beethoven expanded the sonata, the symphony and the piano's sonic power, opening the door to the Romantic era.",
        ),
      },
    ],
  },
  {
    id: "romantic",
    title: tx("Romanticismo", "Romantic"),
    dates: tx("c. 1815–1910", "c. 1815–1910"),
    startYear: 1815,
    endYear: 1910,
    aliases: [
      "romanticismo",
      "romantic",
      "romanticism",
      "posromanticismo",
      "post-romantic",
      "late romantic",
    ],
    short: tx(
      "Primacía de la emoción individual, el lirismo cantabile, la armonía cromática y el esplendor del piano moderno",
      "Primacy of individual emotion, singing lyricism, chromatic harmony, and the golden age of the modern piano",
    ),
    summary: tx(
      "Del salón parisino al gran concierto ruso: emoción subjetiva, armonía cromática y la edad de oro del piano moderno.",
      "From Parisian salons to Russian concert halls: personal emotion, chromatic harmony, and the golden age of the modern piano.",
    ),
    context: tx(
      md`
        El Romanticismo domina todo el siglo XIX y se prolonga en el posromanticismo hasta
        principios del XX. En un mundo sacudido por la Revolución Industrial, las revoluciones
        liberales y el despertar de las identidades nacionales, el artista ya no busca solo
        equilibrio clásico: aspira a expresar la intimidad, el anhelo, la naturaleza y el drama
        personal.

        Es la **edad de oro del piano**. El bastidor de hierro fundido, las cuerdas cruzadas, el
        mecanismo de doble escape y un [pedal de resonancia](#glossary/sustain-pedal) pleno
        transforman al piano en el instrumento rey, capaz tanto de la confidencia de salón
        (Chopin, Mendelssohn) como de la densidad orquestal y el virtuosismo heroico (Liszt,
        Rajmáninov). La armonía se tiñe de [cromatismo](#glossary/chromaticism), [mezcla
        modal](#chromatic.mixture) y modulaciones lejanas, el [rubato](#glossary/rubato)
        flexibiliza el pulso, y las piezas breves de carácter florecen junto a las grandes formas.
      `,
      md`
        Romanticism shaped the entire 19th century and lived on through late Romanticism into the
        early 20th. Amid the Industrial Revolution, liberal upheavals and rising national
        identities, artists sought more than Classical poise: they aimed for intimacy, longing,
        nature and personal drama.

        It was the **golden age of the piano**. The cast-iron frame, overstrung strings,
        double-escapement action and rich [sustain pedal](#glossary/sustain-pedal) turned the
        piano into the era's supreme instrument—equally at home in intimate salons (Chopin,
        Mendelssohn) and orchestral-scale concert halls (Liszt, Rachmaninoff). Harmony grew rich
        with [chromaticism](#glossary/chromaticism), [modal mixture](#chromatic.mixture) and
        distant keys, [rubato](#glossary/rubato) freed the pulse, and short character pieces
        flourished beside large-scale works.
      `,
    ),
    traits: [
      tx(
        "Expresión subjetiva, lirismo y nacionalismos musicales",
        "Subjective expression, lyricism and musical nationalism",
      ),
      tx(
        "Armonía cromática, mezcla modal y modulaciones audaces",
        "Chromatic harmony, modal mixture and bold modulations",
      ),
      tx(
        "Madurez mecánica y sonora del piano moderno",
        "Mechanical and sonic maturity of the modern piano",
      ),
      tx(
        "Piezas de carácter (nocturno, preludio, balada, marcha) y rubato",
        "Character pieces (nocturne, prelude, ballade, march) and rubato",
      ),
    ],
    topics: ["chromatic.mixture", "chromatic.augmented", "modulation.chromatic"],
    styles: [
      {
        id: "nocturne",
        period: "romantic",
        title: tx("Nocturno", "Nocturne"),
        aliases: ["nocturno", "nocturne"],
        short: tx(
          "Pieza romántica íntima de melodía cantada y ornamentada sobre un acompañamiento ondulante de la mano izquierda",
          "An intimate Romantic piece with a singing, ornamented melody floating over a rolling left-hand accompaniment",
        ),
        body: tx(
          md`
            Inaugurado para el piano por el irlandés John Field y elevado a poesía pura por
            Frédéric Chopin, el [nocturno](#glossary/nocturne) evoca la quietud y la ensoñación
            de la noche. Su rasgo inconfundible es el diálogo entre una mano derecha que canta
            con los giros del [bel canto](#glossary/bel-canto) italiano —llena de adornos cada
            vez que vuelve el tema— y una mano izquierda que sostiene la armonía mediante
            arpegios amplios o saltos suaves envueltos en pedal.
          `,
          md`
            Pioneered for the piano by the Irish composer John Field and lifted to pure poetry by
            Frédéric Chopin, the [nocturne](#glossary/nocturne) evokes the stillness and reverie
            of night. Its hallmark is a right hand singing with the grace of Italian
            [bel canto](#glossary/bel-canto)—spinning fresh ornaments each time the tune
            returns—above a left hand that cradles the harmony in wide arpeggios or gentle
            pedal-bathed leaps.
          `,
        ),
        term: "nocturne",
        topic: "form.textures",
      },
      {
        id: "march",
        period: "romantic",
        title: tx("Marcha", "March"),
        aliases: ["marcha", "march", "marcha nupcial", "wedding march"],
        short: tx(
          "Pieza procesional o festiva en compás binario o cuaternario de pulso firme y ritmos marcados con puntillo",
          "A processional or festive piece in duple or quadruple meter with a firm pulse and crisp dotted rhythms",
        ),
        body: tx(
          md`
            Nacida para acompañar desfiles y ceremonias, la **marcha** se apoya en un compás
            binario o cuaternario regular, fanfarrias y ritmos con puntillo o tresillos incisivos.
            En el siglo XIX pasó a las obras teatrales, sinfónicas y pianísticas en registros muy
            distintos —de la marcha fúnebre a la procesión nupcial—, casi siempre en forma
            ternaria con una sección central más lírica (*trío*) o en rondó solemne.
          `,
          md`
            Born to pace parades and ceremonies, the **march** rests on a steady duple or
            quadruple meter, fanfare figures, and crisp dotted rhythms or triplets. In the 19th
            century it entered theatrical, symphonic and piano music across every mood—from
            funeral marches to wedding processionals—usually in ternary form with a lyrical
            middle *trio* or a stately rondo.
          `,
        ),
        topic: "basics.meter",
      },
      {
        id: "romantic-prelude",
        period: "romantic",
        title: tx("Preludio", "Prelude"),
        aliases: ["preludio", "prelude"],
        short: tx(
          "Pieza romántica autónoma y breve que concentra un único gesto musical, textura o atmósfera dramática",
          "A standalone Romantic piece that concentrates a single musical gesture, texture, or dramatic atmosphere",
        ),
        body: tx(
          md`
            En el Romanticismo, el [preludio](#glossary/prelude) se independiza de la fuga
            barroca y se convierte en una forma autónoma —primero en el ciclo de los 24 preludios
            de Chopin y más tarde en los de Scriabin y Rajmáninov—. Sin obligación de introducir
            otra obra, puede durar menos de un minuto o levantarse con una arquitectura
            monumental en tres partes, sosteniendo de principio a fin una célula rítmica, un
            motivo obsesivo o una sonoridad casi orquestal.
          `,
          md`
            In the Romantic era, the [prelude](#glossary/prelude) broke free from the Baroque
            fugue to stand on its own—first in Chopin's cycle of 24 preludes and later in
            Scriabin and Rachmaninoff. No longer tied to introducing another work, it could be an
            epigram or a monumental three-part drama built from a single rhythmic cell, recurring
            motif or orchestral keyboard texture.
          `,
        ),
        term: "prelude",
        topic: "form.sections",
      },
    ],
    questions: [
      {
        period: "romantic",
        style: "nocturne",
        musician: "chopin",
        prompt: tx(
          "¿Qué tradición vocal inspiró directamente el lirismo de los nocturnos de Frédéric Chopin?",
          "Which vocal tradition directly inspired the lyricism of Frédéric Chopin's nocturnes?",
        ),
        options: [
          tx(
            "El *bel canto* de la ópera italiana (Bellini, Donizetti)",
            "Italian operatic *bel canto* (Bellini, Donizetti)",
          ),
          tx(
            "El canto gregoriano medieval sin acompañamiento",
            "Unaccompanied medieval Gregorian chant",
          ),
          tx(
            "El canto coral luterano a cuatro voces de Leipzig",
            "Four-part Lutheran chorale singing in Leipzig",
          ),
          tx(
            "El *scat* improvisado del jazz vocal de los años cuarenta",
            "Improvised *scat* singing of 1940s vocal jazz",
          ),
        ],
        explanation: tx(
          "Chopin adoraba la ópera italiana —especialmente a Vincenzo Bellini— y trasladó al piano sus líneas largas, flexibles y ornamentadas sobre un acompañamiento sencillo.",
          "Chopin loved Italian opera—especially Vincenzo Bellini—and translated its long, flexible, ornamented vocal lines to the piano over an understated accompaniment.",
        ),
      },
      {
        period: "romantic",
        musician: "mendelssohn",
        prompt: tx(
          "Además de sus obras, ¿qué hito histórico impulsó Felix Mendelssohn en 1829?",
          "Besides his own compositions, what historical milestone did Felix Mendelssohn spark in 1829?",
        ),
        options: [
          tx(
            "El redescubrimiento de J. S. Bach al dirigir en Berlín la *Pasión según san Mateo*",
            "The Bach revival by conducting the *St Matthew Passion* in Berlin",
          ),
          tx(
            "La invención del sistema de cifrado de jazz con acordes alterados",
            "The invention of jazz chord-symbol notation with altered tensions",
          ),
          tx(
            "La construcción del primer pianoforte en Florencia",
            "The construction of the first fortepiano in Florence",
          ),
          tx(
            "El estreno de *El clave bien temperado* en París",
            "The Paris premiere of *The Well-Tempered Clavier*",
          ),
        ],
        explanation: tx(
          "Con apenas veinte años, Mendelssohn dirigió en Berlín la *Pasión según san Mateo* casi un siglo después de su creación, devolviendo la música de Bach al centro de la vida concertística.",
          "At just twenty, Mendelssohn conducted the *St Matthew Passion* in Berlin nearly a century after its premiere, restoring Bach to the heart of concert life.",
        ),
      },
      {
        period: "romantic",
        style: "romantic-prelude",
        musician: "rachmaninoff",
        prompt: tx(
          "¿Qué sonoridad característica de la tradición rusa evoca con frecuencia la escritura pianística de Sergei Rachmaninoff, especialmente en su *Preludio op. 3 n.º 2*?",
          "Which characteristic Russian sound does Sergei Rachmaninoff's piano writing often evoke, especially in his *Prelude Op. 3 No. 2*?",
        ),
        options: [
          tx(
            "El tañido grave y resonante de las campanas de las iglesias rusas",
            "The deep, resonant tolling of Russian church bells",
          ),
          tx(
            "El punteo seco del clave francés del siglo XVII",
            "The crisp plucking of the 17th-century French harpsichord",
          ),
          tx(
            "El rasgueo del bandoneón rioplatense",
            "The bellows accents of the Río de la Plata bandoneon",
          ),
          tx(
            "Los metalófonos del gamelán javanés",
            "The bronze metallophones of the Javanese gamelan",
          ),
        ],
        explanation: tx(
          "Desde su infancia cerca de Nóvgorod, el sonido de las campanas marcó toda la obra de Rajmáninov: acordes graves, octavas solemnes y resonancias mantenidas con pedal.",
          "From his childhood near Novgorod, church bells left a lifelong mark on Rachmaninoff's music: deep chords, solemn octaves and ringing pedal resonances.",
        ),
      },
    ],
  },
  {
    id: "impressionism",
    title: tx("Impresionismo", "Impressionism"),
    dates: tx("c. 1880–1920", "c. 1880–1920"),
    startYear: 1880,
    endYear: 1920,
    aliases: ["impresionismo", "impressionism", "impressionist", "impresionista"],
    short: tx(
      "Estética francesa de luz, color tímbrico y atmósfera que libera los acordes y abraza modos y escalas no tradicionales",
      "A French aesthetic of light, tonal color, and atmosphere that frees chords from resolution and embraces modes and non-traditional scales",
    ),
    summary: tx(
      "París en el cambio de siglo: luz, timbre, escalas modales y un nuevo modo de hacer respirar al piano.",
      "Turn-of-the-century Paris: light, timbre, modal scales, and a new way of letting the piano breathe.",
    ),
    context: tx(
      md`
        Nacido en el París de la *Belle Époque* —en paralelo con la pintura impresionista (Monet)
        y la poesía simbolista (Verlaine, Mallarmé)—, el Impresionismo musical reacciona contra
        el énfasis monumental del posromanticismo germánico. En lugar de grandes desarrollos
        temáticos o tensiones obligadas hacia una cadencia, privilegia el **color sonoro**, la
        insinuación y el matiz fugaz.

        En su armonía los acordes de séptima, novena y los bloques paralelos valen por su propio
        timbre sin necesidad de resolver según las reglas escolares; conviven los modos
        antiguos, las escalas pentatónicas y la [escala de tonos enteros](#glossary/whole-tone-scale),
        estimulados por músicas extraeuropeas como el gamelán javanés que causó sensación en la
        Exposición Universal de París de 1889. Al piano, el uso sutil del
        [pedal de resonancia](#glossary/sustain-pedal) y de los registros extremos crea planos de
        sonido transparentes y velados.
      `,
      md`
        Born in *Belle Époque* Paris—alongside Impressionist painting (Monet) and Symbolist
        poetry (Verlaine, Mallarmé)—musical Impressionism reacted against the monumental weight
        of German late Romanticism. Rather than sweeping thematic development or obligatory
        cadential drive, it prized **tone color**, suggestion and fleeting nuance.

        In its harmony, seventh and ninth chords and parallel chord streams are savored for
        their own shimmer without having to resolve by textbook rules; church modes, pentatonic
        scales and the [whole-tone scale](#glossary/whole-tone-scale) mingle freely, spurred by
        non-Western music such as the Javanese gamelan heard at the 1889 Paris World's Fair. At
        the piano, refined [sustain pedal](#glossary/sustain-pedal) work and wide registers paint
        translucent layers of sound.
      `,
    ),
    traits: [
      tx(
        "Color tímbrico, atmósfera y sugerencia poética",
        "Tone color, atmosphere and poetic suggestion",
      ),
      tx(
        "Modos antiguos, escalas pentatónicas y de tonos enteros",
        "Church modes, pentatonic and whole-tone scales",
      ),
      tx(
        "Acordes paralelos y disonancias liberadas de resolución",
        "Parallel chords and dissonances freed from strict resolution",
      ),
      tx(
        "Uso sutil del pedal de resonancia y del registro pianístico",
        "Subtle pedaling and layered piano registers",
      ),
    ],
    topics: ["scales.major", "chords.sevenths"],
    styles: [
      {
        id: "piano-suite",
        period: "impressionism",
        title: tx("Suite para piano", "Piano suite"),
        aliases: ["suite para piano", "piano suite", "suite"],
        short: tx(
          "Colección de piezas contrastantes para piano que a menudo reinterpreta nombres de danzas antiguas con lenguaje moderno",
          "A collection of contrasting piano pieces that often recasts antique dance titles in a modern harmonic language",
        ),
        body: tx(
          md`
            A finales del siglo XIX y principios del XX, compositores franceses como Debussy y
            Ravel rescatan la **suite** de los clavecinistas barrocos (Couperin, Rameau) como
            homenaje a la claridad francesa frente al sinfonismo alemán. Títulos como preludio,
            minué o pasapié conviven con estampas poéticas de gran libertad rítmica y armónica.

            En la *Suite bergamasque* (1890–1905), el célebre *Clair de lune* ocupa el lugar de
            la pieza lenta central, uniendo delicadeza arcaizante con una sonoridad plenamente
            moderna.
          `,
          md`
            Around the turn of the 20th century, French composers like Debussy and Ravel revived
            the **suite** of Baroque harpsichordists (Couperin, Rameau) as a tribute to French
            clarity against German symphonism. Titles such as prelude, minuet or passepied sit
            beside poetic tableaux of great rhythmic and harmonic freedom.

            In the *Suite bergamasque* (1890–1905), the famous *Clair de lune* takes the slow
            centerpiece slot, blending antique grace with an unmistakably modern sonic glow.
          `,
        ),
        topic: "form.textures",
      },
    ],
    questions: [
      {
        period: "impressionism",
        musician: "debussy",
        prompt: tx(
          "¿Qué acontecimiento de 1889 en París marcó profundamente el oído armónico y tímbrico de Claude Debussy?",
          "Which 1889 event in Paris deeply shaped Claude Debussy's sense of harmony and timbre?",
        ),
        options: [
          tx(
            "La Exposición Universal de París, donde escuchó el gamelán javanés y otras músicas extraeuropeas",
            "The Paris World's Fair, where he heard Javanese gamelan and other non-Western music",
          ),
          tx(
            "El estreno en Viena de la Novena Sinfonía de Beethoven",
            "The Vienna premiere of Beethoven's Ninth Symphony",
          ),
          tx(
            "La apertura del club Minton's Playhouse en Harlem",
            "The opening of Minton's Playhouse in Harlem",
          ),
          tx(
            "La publicación del tratado de teclado de C. P. E. Bach",
            "The publication of C. P. E. Bach's keyboard treatise",
          ),
        ],
        explanation: tx(
          "En la Exposición Universal de 1889 Debussy quedó fascinado por las escalas pentatónicas, la superposición rítmica y las resonancias del gamelán javanés.",
          "At the 1889 Paris Exposition, Debussy was captivated by the pentatonic scales, layered rhythms and shimmering sonorities of the Javanese gamelan.",
        ),
      },
      {
        period: "impressionism",
        style: "piano-suite",
        musician: "debussy",
        prompt: tx(
          "¿Qué poeta simbolista francés inspiró el título y la atmósfera de *Clair de lune* en la *Suite bergamasque*?",
          "Which French Symbolist poet inspired the title and atmosphere of *Clair de lune* in the *Suite bergamasque*?",
        ),
        options: [
          tx("Paul Verlaine", "Paul Verlaine"),
          tx("William Shakespeare", "William Shakespeare"),
          tx("Johann Wolfgang von Goethe", "Johann Wolfgang von Goethe"),
          tx("Alfredo Le Pera", "Alfredo Le Pera"),
        ],
        explanation: tx(
          "El poema «Clair de lune» de *Fêtes galantes* (1869) de Paul Verlaine evoca máscaras, bergamascas y paisajes lunares que dieron nombre tanto a la pieza como a toda la suite.",
          "Paul Verlaine's poem “Clair de lune” from *Fêtes galantes* (1869) evokes masks, bergamasques and moonlit landscapes that named both the movement and the whole suite.",
        ),
      },
    ],
  },
  {
    id: "tango",
    title: tx("Tango", "Tango"),
    dates: tx("c. 1880–presente", "c. 1880–present"),
    startYear: 1880,
    endYear: null,
    aliases: ["tango"],
    short: tx(
      "Género urbano del Río de la Plata que funde habanera, milonga y lirismo europeo con intensa carga dramática y rítmica",
      "An urban Río de la Plata genre blending habanera, milonga, and European lyricism with dramatic rhythmic intensity",
    ),
    summary: tx(
      "De los arrabales de Buenos Aires y Montevideo a los escenarios del mundo: ritmo de habanera, drama melódico y poesía urbana.",
      "From the ports of Buenos Aires and Montevideo to world stages: habanera pulse, melodic drama, and urban poetry.",
    ),
    context: tx(
      md`
        El [tango](#glossary/tango) surge hacia 1880 en las orillas portuarias del **Río de la
        Plata** (Buenos Aires y Montevideo), crisol de inmigrantes europeos —sobre todo italianos
        y españoles—, población afroplatense y gauchos recién llegados a la ciudad. En su pulso
        se funden la [habanera](#glossary/habanera) cubana, la milonga campera y el candombe.

        Tras conquistar los salones de París en torno a 1910, el tango regresa consagrado a
        América del Sur y vive su gran transformación en los años veinte y treinta de la mano del
        disco, la radio y el cine sonoro. Su lenguaje une armonía tonal expresiva —con
        predominio del modo menor, dominantes secundarias y cromatismos— con una articulación
        afilada: [síncopas](#glossary/syncopation), acentos secos (*marcato*) y frases cantadas
        con gran libertad de [rubato](#glossary/rubato).
      `,
      md`
        [Tango](#glossary/tango) emerged around 1880 in the port neighborhoods of the **Río de la
        Plata** (Buenos Aires and Montevideo), a crossroads of European immigrants (especially
        Italian and Spanish), Afro-Rioplatense communities and rural criollo traditions. Its
        pulse weaves together the Cuban [habanera](#glossary/habanera), the rural milonga and
        candombe.

        After taking Paris by storm around 1910, tango returned to South America with new
        prestige and blossomed in the 1920s and 1930s alongside records, radio and sound cinema.
        Its musical language joins expressive tonal harmony—favoring minor keys, secondary
        dominants and chromatic lines—with razor-sharp [syncopation](#glossary/syncopation),
        incisive *marcato* accents and dramatic [rubato](#glossary/rubato).
      `,
    ),
    traits: [
      tx(
        "Origen rioplatense: mezcla europea, criolla y afroplatense",
        "Río de la Plata roots: European, criollo and Afro-Rioplatense blend",
      ),
      tx(
        "Base rítmica de habanera, marcato y síncopa",
        "Rhythmic foundation of habanera, marcato and syncopation",
      ),
      tx(
        "Contraste dramático entre rigor rítmico y fraseo cantabile",
        "Dramatic contrast between taut rhythm and cantabile phrasing",
      ),
      tx(
        "Bandoneón, violín, guitarra y piano como timbres esenciales",
        "Bandoneon, violin, guitar and piano as core voices",
      ),
    ],
    topics: ["chromatic.secondary", "modulation.direct"],
    styles: [
      {
        id: "tango-cancion",
        period: "tango",
        title: tx("Tango canción", "Tango canción"),
        aliases: ["tango cancion", "tango canción", "tango song", "tango"],
        short: tx(
          "Forma vocal e instrumental rioplatense consolidada desde 1917, centrada en una melodía expresiva y una letra narrativa",
          "A vocal and lyrical Río de la Plata form consolidated from 1917, centered on an expressive melody and narrative lyrics",
        ),
        body: tx(
          md`
            Inaugurado simbólicamente en 1917 cuando Carlos Gardel grabó *Mi noche triste*, el
            **tango canción** dio a la letra poética y a la curva melódica el centro de la escena.
            Suele estructurarse en dos secciones contrastantes —muchas veces una estrofa en modo
            menor y un estribillo en el mayor homónimo o relativo— que alternan el pulso firme de
            la [habanera](#glossary/habanera) con suspensiones apasionadas.

            Al piano, ese equilibrio entre rigor de danza en la izquierda y canto flexible en la
            derecha convierte arreglos como *Por una cabeza* en piezas de gran expresividad.
          `,
          md`
            Symbolically launched in 1917 when Carlos Gardel recorded *Mi noche triste*, the
            **tango canción** placed poetic storytelling and melodic contour at center stage. It
            commonly unfolds in two contrasting sections—often a minor-key verse and a parallel
            or relative major refrain—alternating the crisp [habanera](#glossary/habanera) pulse
            with sweeping lyrical phrasing.

            At the piano, balancing dance discipline in the left hand against a singing right
            hand gives arrangements like *Por una cabeza* unmistakable drama.
          `,
        ),
        term: "tango",
        topic: "form.sections",
      },
    ],
    questions: [
      {
        period: "tango",
        style: "tango-cancion",
        musician: "gardel",
        prompt: tx(
          "¿En qué región nació el tango a finales del siglo XIX?",
          "In which region was tango born in the late 19th century?",
        ),
        options: [
          tx(
            "En el Río de la Plata (Buenos Aires y Montevideo)",
            "In the Río de la Plata (Buenos Aires and Montevideo)",
          ),
          tx("En el barrio de Harlem en Nueva York", "In the Harlem neighborhood of New York"),
          tx("En las cortes de Viena y Salzburgo", "In the courts of Vienna and Salzburg"),
          tx("En los salones de París durante el siglo XVIII", "In 18th-century Parisian salons"),
        ],
        explanation: tx(
          "El tango nació hacia 1880 en las ciudades portuarias de Buenos Aires y Montevideo, del cruce de culturas inmigrantes, afroplatenses y criollas.",
          "Tango emerged around 1880 in the port cities of Buenos Aires and Montevideo, out of the meeting of immigrant, Afro-Rioplatense and criollo cultures.",
        ),
      },
      {
        period: "tango",
        style: "tango-cancion",
        musician: "gardel",
        prompt: tx(
          "¿Qué figura histórica consolidó el *tango canción* y compuso *Por una cabeza* junto al letrista Alfredo Le Pera?",
          "Which historical figure consolidated the *tango canción* and composed *Por una cabeza* with lyricist Alfredo Le Pera?",
        ),
        options: [
          tx("Carlos Gardel", "Carlos Gardel"),
          tx("Thomas «Fats» Waller", 'Thomas "Fats" Waller'),
          tx("Claude Debussy", "Claude Debussy"),
          tx("Frédéric Chopin", "Frédéric Chopin"),
        ],
        explanation: tx(
          "Carlos Gardel transformó el tango en un gran arte vocal desde 1917 y compuso *Por una cabeza* en 1935 junto a Alfredo Le Pera para la película *Tango Bar*.",
          "Carlos Gardel turned tango into a major vocal art from 1917 and composed *Por una cabeza* in 1935 with Alfredo Le Pera for the film *Tango Bar*.",
        ),
      },
    ],
  },
  {
    id: "jazz",
    title: tx("Jazz", "Jazz"),
    dates: tx("c. 1900–presente", "c. 1900–present"),
    startYear: 1900,
    endYear: null,
    aliases: ["jazz"],
    short: tx(
      "Tradición musical afroamericana basada en la improvisación, el swing, el blues y una armonía moderna en continua reinvención",
      "An African-American musical tradition built on improvisation, swing, the blues, and a continuously evolving modern harmony",
    ),
    summary: tx(
      "De Nueva Orleans y Harlem a la calle 52: improvisación, swing, blues y la reinvención constante del piano.",
      "From New Orleans and Harlem to 52nd Street: improvisation, swing, blues, and the constant reinvention of the piano.",
    ),
    context: tx(
      md`
        El jazz nace a comienzos del siglo XX en **Nueva Orleans** del encuentro entre las
        tradiciones musicales afroamericanas ([blues](#glossary/blues), espirituales,
        [ragtime](#glossary/ragtime), bandas de metales) y el lenguaje armónico europeo. Con la
        Gran Migración hacia el norte se expande por Chicago, Kansas City y **Nueva York** —del
        Harlem de los años veinte a la calle 52 de los cuarenta—, impulsado por la industria del
        disco y la radio.

        Más que un repertorio cerrado, el jazz es una **forma de crear en tiempo real**: la
        improvisación, el pulso de [swing](#glossary/swing), la [síncopa](#glossary/syncopation)
        y el sello personal del intérprete pesan tanto como la partitura. A menudo toma canciones
        populares (*standards* en forma [AABA](#glossary/aaba)) y las rearmoniza con séptimas,
        [tensiones](#glossary/tensions), progresiones [ii–V–I](#glossary/ii-v-i) y
        [sustituciones de tritono](#glossary/tritone-substitution).
      `,
      md`
        Jazz was born at the turn of the 20th century in **New Orleans** from the meeting of
        African-American musical traditions ([blues](#glossary/blues), spirituals,
        [ragtime](#glossary/ragtime), brass bands) and European harmony. Carried north by the
        Great Migration to Chicago, Kansas City and **New York**—from 1920s Harlem to 1940s 52nd
        Street—it spread rapidly through recordings and radio.

        More than a fixed repertoire, jazz is an **art of real-time creation**: improvisation,
        [swing](#glossary/swing) feel, [syncopation](#glossary/syncopation) and an individual
        voice matter as much as the written score. Players routinely recast popular
        [AABA](#glossary/aaba) standards with seventh chords, [tensions](#glossary/tensions),
        [ii–V–I](#glossary/ii-v-i) progressions and
        [tritone substitutions](#glossary/tritone-substitution).
      `,
    ),
    traits: [
      tx(
        "Improvisación y reinterpretación de temas y standards",
        "Improvisation and reinterpretation of originals and standards",
      ),
      tx(
        "Pulso de swing, síncopa y herencia del blues",
        "Swing feel, syncopation and blues heritage",
      ),
      tx(
        "Armonía de séptimas, tensiones y sustituciones de tritono",
        "Seventh chords, tensions and tritone substitutions",
      ),
      tx(
        "Evolución rápida: ragtime → stride → swing → bebop",
        "Rapid evolution: ragtime → stride → swing → bebop",
      ),
    ],
    topics: ["chords.sevenths", "chromatic.altered", "form.textures"],
    styles: [
      {
        id: "stride",
        period: "jazz",
        title: tx("Stride", "Stride"),
        aliases: ["stride", "stride piano", "piano stride", "harlem stride"],
        short: tx(
          "Estilo pianístico virtuoso de Harlem donde la mano izquierda salta entre un bajo grave y un acorde central con impulso de swing",
          "A virtuosic Harlem piano style in which the left hand leaps between a low bass and a middle-register chord with swinging drive",
        ),
        body: tx(
          md`
            El **stride** nace en Harlem durante los años veinte como evolución libre, rápida y
            con [swing](#glossary/swing) del [ragtime](#glossary/ragtime), impulsado en las
            *rent parties* y duelos pianísticos por James P. Johnson, Willie «The Lion» Smith y
            Thomas «Fats» Waller.

            Su sello es el movimiento «a zancadas» de la mano izquierda: bajo (nota, octava o
            décima) en los tiempos 1 y 3 y acorde en el 2 y el 4, supliendo a toda una sección
            rítmica mientras la derecha despliega melodías sincopadas, octavas y adornos de gran
            virtuosismo. Su huella siguió viva en pianistas modernos como Art Tatum y Thelonious
            Monk.
          `,
          md`
            **Stride** grew up in 1920s Harlem as a faster, freer, [swinging](#glossary/swing)
            evolution of [ragtime](#glossary/ragtime), forged at rent parties and cutting
            contests by James P. Johnson, Willie "The Lion" Smith and Thomas "Fats" Waller.

            Its signature is the striding left hand—bass (single note, octave or tenth) on beats
            1 and 3, chord in the middle register on 2 and 4—acting as a whole rhythm section
            while the right hand spins syncopated melodies, octaves and dazzling runs. Its legacy
            lived on in modern masters like Art Tatum and Thelonious Monk.
          `,
        ),
        term: "stride",
        topic: "form.textures",
      },
      {
        id: "bebop",
        period: "jazz",
        title: tx("Bebop", "Bebop"),
        aliases: ["bebop", "bop", "jazz moderno", "modern jazz"],
        short: tx(
          "Revolución del jazz moderno de los años cuarenta con armonías densas, frases asimétricas y enfoque de música de escucha",
          "The 1940s modern jazz revolution marked by dense harmonies, asymmetric phrasing, and an intense listening focus",
        ),
        body: tx(
          md`
            El **bebop** surge a comienzos de los años cuarenta en clubes de Nueva York como
            Minton's Playhouse, de la mano de Charlie Parker, Dizzy Gillespie, Thelonious Monk,
            Kenny Clarke y Bud Powell. Frente a los arreglos bailables de las *big bands* de la
            era del swing, apuesta por pequeños grupos donde el jazz se afirma como arte de
            escucha exigente.

            Multiplica las [sustituciones de tritono](#glossary/tritone-substitution), las
            [tensiones](#glossary/tensions) alteradas, las líneas cromáticas rápidas y el
            [comping](#glossary/comping) irregular en el piano. En manos de Thelonious Monk, el
            lenguaje moderno del bebop se funde además con el [stride](#glossary/stride) de
            Harlem, silencios insólitos y disonancias muy personales.
          `,
          md`
            **Bebop** emerged in the early 1940s at New York clubs like Minton's Playhouse,
            pioneered by Charlie Parker, Dizzy Gillespie, Thelonious Monk, Kenny Clarke and Bud
            Powell. Breaking away from dance-oriented swing big bands, it favored small combos
            that claimed jazz as an intense listening art.

            It packed music with [tritone substitutions](#glossary/tritone-substitution), altered
            [tensions](#glossary/tensions), brisk chromatic lines and syncopated piano
            [comping](#glossary/comping). In Thelonious Monk's hands, modern bebop harmony also
            fused directly with Harlem [stride](#glossary/stride), striking silences and angular
            dissonances.
          `,
        ),
        term: "bebop",
        topic: "chromatic.altered",
      },
    ],
    questions: [
      {
        period: "jazz",
        style: "stride",
        musician: "fats-waller",
        prompt: tx(
          "¿En qué barrio de Nueva York floreció el *stride piano* en los años veinte con James P. Johnson y Fats Waller?",
          "In which New York neighborhood did *stride piano* flourish in the 1920s with James P. Johnson and Fats Waller?",
        ),
        options: [
          tx("Harlem", "Harlem"),
          tx("Montmartre", "Montmartre"),
          tx("El Abasto", "El Abasto"),
          tx("Leipzig", "Leipzig"),
        ],
        explanation: tx(
          "El *stride* nació en las *rent parties* y clubes de Harlem en los años veinte a partir del *ragtime*, con James P. Johnson, Willie «The Lion» Smith y Fats Waller como figuras centrales.",
          "*Stride* grew out of 1920s Harlem rent parties and clubs from *ragtime*, led by James P. Johnson, Willie “The Lion” Smith and Fats Waller.",
        ),
      },
      {
        period: "jazz",
        style: "bebop",
        musician: "thelonious-monk",
        prompt: tx(
          "¿Qué club neoyorquino fue laboratorio clave del nacimiento del *bebop*, con Thelonious Monk como pianista residente?",
          "Which New York club was a key laboratory for the birth of *bebop*, with Thelonious Monk as house pianist?",
        ),
        options: [
          tx("Minton's Playhouse", "Minton's Playhouse"),
          tx("La Scala de Milán", "La Scala in Milan"),
          tx("La iglesia de Santo Tomás de Leipzig", "St. Thomas Church in Leipzig"),
          tx("El Teatro Colón de Buenos Aires", "Teatro Colón in Buenos Aires"),
        ],
        explanation: tx(
          "A comienzos de los años cuarenta, las *jam sessions* nocturnas de Minton's Playhouse en Harlem reunieron a Monk, Dizzy Gillespie, Charlie Parker y Kenny Clarke en el alumbramiento del bebop.",
          "In the early 1940s, late-night jam sessions at Minton's Playhouse in Harlem brought together Monk, Dizzy Gillespie, Charlie Parker and Kenny Clarke to forge bebop.",
        ),
      },
      {
        period: "jazz",
        style: "bebop",
        musician: "thelonious-monk",
        prompt: tx(
          "¿Cómo transformó el *bebop* el papel del jazz en los años cuarenta frente a la era del *swing*?",
          "How did *bebop* transform the role of jazz in the 1940s compared with the *swing* era?",
        ),
        options: [
          tx(
            "Pasó de las grandes orquestas de baile a pequeños grupos de escucha con armonías más complejas",
            "It shifted from dance-oriented big bands to small listening combos with denser harmonies",
          ),
          tx(
            "Eliminó la improvisación para ceñirse a partituras barrocas estrictas",
            "It eliminated improvisation in favor of strict Baroque notation",
          ),
          tx(
            "Sustituyó el piano por el clave y el bajo continuo",
            "It replaced the piano with harpsichord and basso continuo",
          ),
          tx(
            "Redujo la armonía a tríadas diatónicas sin séptimas ni alteraciones",
            "It stripped harmony back to plain diatonic triads without sevenths or alterations",
          ),
        ],
        explanation: tx(
          "El bebop reivindicó el jazz como música de concierto y vanguardia en combos pequeños, multiplicando el tempo, las líneas cromáticas y las sustituciones armónicas.",
          "Bebop claimed jazz as an avant-garde concert art in small combos, accelerating tempos and expanding chromatic lines and harmonic substitutions.",
        ),
      },
    ],
  },
];

const BY_ID = new Map<PeriodId, Period>(PERIODS.map((period) => [period.id, period]));
const STYLES_BY_ID = new Map<string, StyleEntry>(
  PERIODS.flatMap((period) => period.styles.map((style) => [style.id, style])),
);

export function periodById(id: string): Period | undefined {
  return BY_ID.get(id as PeriodId);
}

export function styleById(id: string): StyleEntry | undefined {
  return STYLES_BY_ID.get(id);
}

export function allStyles(): StyleEntry[] {
  return PERIODS.flatMap((period) => period.styles);
}

export function allHistoryQuestions(): HistoryQuestion[] {
  return PERIODS.flatMap((period) => period.questions);
}
