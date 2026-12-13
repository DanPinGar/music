/**
 * Biographies of the composers and pianists represented in the library's repertoire, in
 * chronological order by birth year, written by hand in both languages.
 */

import { md, type Text, tx } from "@/features/theory/text";
import type { PeriodId } from "./periods";

export interface Musician {
  /** Lowercase letters and hyphens: "js-bach", "thelonious-monk". */
  readonly id: string;
  /** Full name as shown in headings and exam options. */
  readonly name: Text;
  /** Compact surname or nickname for tight timeline labels. */
  readonly shortName: string;
  /** CSS `object-position` centering the musician's face inside cropped portraits. */
  readonly portraitPosition: string;
  readonly born: number;
  readonly died: number;
  /** Birthplace and main centers of activity. */
  readonly origin: Text;
  /** Primary historical period where this musician's card appears. */
  readonly period: PeriodId;
  /** Additional periods closely associated with this musician (excluded as wrong exam options). */
  readonly secondaryPeriods?: readonly PeriodId[];
  /** Styles within the History tab linked to this musician. */
  readonly styles: readonly string[];
  /** Aliases matching a video's `artist` field (case, accents and punctuation ignored). */
  readonly aliases: readonly string[];
  /** One-line portrait that never names the musician (used in exam questions). */
  readonly short: Text;
  /** Multi-paragraph Markdown biography: life, style, keyboard legacy and key pieces. */
  readonly bio: Text;
  /** Representative works to orient the reader. */
  readonly works: readonly Text[];
}

export const MUSICIANS: readonly Musician[] = [
  {
    id: "js-bach",
    name: tx("Johann Sebastian Bach", "Johann Sebastian Bach"),
    shortName: "J. S. Bach",
    portraitPosition: "50% 22%",
    born: 1685,
    died: 1750,
    origin: tx("Eisenach – Leipzig, Alemania", "Eisenach – Leipzig, Germany"),
    period: "baroque",
    styles: ["prelude-and-fugue", "aria-sarabande"],
    aliases: ["j s bach", "johann sebastian bach", "js bach", "bach"],
    short: tx(
      "Maestro alemán del contrapunto barroco y *Thomaskantor* de Leipzig, autor de *El clave bien temperado* y las *Variaciones Goldberg*",
      "German master of Baroque counterpoint and Leipzig *Thomaskantor*, composer of *The Well-Tempered Clavier* and the *Goldberg Variations*",
    ),
    bio: tx(
      md`
        Nacido en Eisenach en el seno de una extensa dinastía de músicos luteranos, quedó
        huérfano a los nueve años y se formó con su hermano mayor copiando y estudiando a los
        grandes maestros alemanes, italianos y franceses. En su juventud se dio a conocer sobre
        todo como organista prodigioso en Arnstadt, Mühlhausen y la corte ducal de Weimar.

        Entre 1717 y 1723 fue maestro de capilla en **Köthen**, una etapa dedicada a la música
        instrumental en la que nacieron los *Conciertos de Brandeburgo*, las suites y el primer
        libro de *El clave bien temperado* (1722), abierto por el célebre *Preludio y fuga en Do
        mayor, BWV 846*. Desde 1723 hasta su muerte ocupó el cargo de *Thomaskantor* en
        **Leipzig**, donde escribió centenares de cantatas, las grandes Pasiones y cumbres
        tardías del teclado como las *Variaciones Goldberg* (1741) y *El arte de la fuga*.

        Aunque concibió su música para clave, clavicordio y órgano, su fusión de rigor
        contrapuntístico y arquitectura armónica es la piedra angular del estudio pianístico
        desde Mozart y Beethoven hasta el jazz moderno.
      `,
      md`
        Born in Eisenach into a vast dynasty of Lutheran musicians, he was orphaned at nine and
        trained with his older brother by copying and absorbing German, Italian and French
        masters. Early in life he was renowned above all as a formidable organist in Arnstadt,
        Mühlhausen and the ducal court of Weimar.

        From 1717 to 1723 he served as Kapellmeister in **Köthen**, an instrumental golden years
        that yielded the *Brandenburg Concertos*, the suites and Book I of *The Well-Tempered
        Clavier* (1722), opened by the celebrated *Prelude and Fugue in C major, BWV 846*. From
        1723 until his death he was *Thomaskantor* in **Leipzig**, composing hundreds of
        cantatas, the great Passions and late keyboard summits such as the *Goldberg Variations*
        (1741) and *The Art of Fugue*.

        Though written for harpsichord, clavichord and organ, his union of contrapuntal mastery
        and harmonic architecture has anchored piano study from Mozart and Beethoven to modern
        jazz.
      `,
    ),
    works: [
      tx(
        "El clave bien temperado, BWV 846–893 (1722, 1742)",
        "The Well-Tempered Clavier, BWV 846–893 (1722, 1742)",
      ),
      tx("Variaciones Goldberg, BWV 988 (1741)", "Goldberg Variations, BWV 988 (1741)"),
      tx("Pasión según san Mateo, BWV 244 (1727)", "St Matthew Passion, BWV 244 (1727)"),
    ],
  },
  {
    id: "cpe-bach",
    name: tx("Carl Philipp Emanuel Bach", "Carl Philipp Emanuel Bach"),
    shortName: "C. P. E. Bach",
    portraitPosition: "50% 28%",
    born: 1714,
    died: 1788,
    origin: tx("Weimar – Berlín – Hamburgo, Alemania", "Weimar – Berlin – Hamburg, Germany"),
    period: "preclassical",
    styles: ["sensitive-style"],
    aliases: ["c p e bach", "cpe bach", "carl philipp emanuel bach"],
    short: tx(
      "Figura central del estilo sensible en Berlín y Hamburgo, autor del gran tratado de teclado del siglo XVIII",
      "Central figure of the sensitive style in Berlin and Hamburg, author of the 18th century's landmark keyboard treatise",
    ),
    bio: tx(
      md`
        Hijo de Johann Sebastian Bach y ahijado de Georg Philipp Telemann, creció rodeado de
        música en Köthen y Leipzig antes de estudiar Derecho en Frankfurt del Óder. En 1740 entró
        al servicio del rey Federico el Grande en **Berlín** como clavecinista de cámara, puesto
        que ocupó casi treinta años, y en 1768 sucedió a Telemann como director musical de las
        cinco grandes iglesias de **Hamburgo**.

        Más famoso en su propia época que su padre, fue el gran adalid del **estilo sensible**
        (*Empfindsamer Stil*): sus sonatas, fantasías y piezas breves —como el impetuoso
        *Solfeggietto* en Do menor (1766)— sorprenden por sus giros armónicos bruscos, silencios
        expresivos y energía nerviosa. Su tratado *Ensayo sobre el verdadero arte de tocar los
        instrumentos de teclado* (1753–1762) enseñó digitación, ornamentación y expresión a toda
        la generación clásica: Haydn lo estudió al dedillo y Mozart afirmó que él era «el padre»
        de todos ellos.
      `,
      md`
        Son of Johann Sebastian Bach and godson of Georg Philipp Telemann, he grew up immersed in
        music in Köthen and Leipzig before studying law in Frankfurt an der Oder. In 1740 he
        joined King Frederick the Great's court in **Berlin** as chamber harpsichordist for
        nearly thirty years, and in 1768 succeeded Telemann as music director of **Hamburg's**
        five principal churches.

        Far more famous in his own lifetime than his father, he championed the **sensitive
        style** (*Empfindsamer Stil*): his sonatas, fantasias and short pieces—like the fiery
        *Solfeggietto* in C minor (1766)—startle with abrupt harmonic shifts, expressive silences
        and taut energy. His *Essay on the True Art of Playing Keyboard Instruments* (1753–1762)
        taught fingering, ornament and expression to the entire Classical generation: Haydn
        studied it closely and Mozart called him "the father" of them all.
      `,
    ),
    works: [
      tx("Solfeggietto en Do menor, H. 220 (1766)", "Solfeggietto in C minor, H. 220 (1766)"),
      tx(
        "Sonatas prusianas y de Wurtemberg (1742–1744)",
        "Prussian and Württemberg Sonatas (1742–1744)",
      ),
      tx(
        "Ensayo sobre el verdadero arte de tocar el teclado (1753–1762)",
        "Essay on the True Art of Playing Keyboard Instruments (1753–1762)",
      ),
    ],
  },
  {
    id: "mozart",
    name: tx("Wolfgang Amadeus Mozart", "Wolfgang Amadeus Mozart"),
    shortName: "Mozart",
    portraitPosition: "50% 26%",
    born: 1756,
    died: 1791,
    origin: tx("Salzburgo – Viena, Austria", "Salzburg – Vienna, Austria"),
    period: "classical",
    styles: ["rondo"],
    aliases: ["mozart", "w a mozart", "wa mozart", "wolfgang amadeus mozart"],
    short: tx(
      "Genio vienés del Clasicismo que llevó la claridad melódica, la ópera y el concierto para piano a una perfección irrepetible",
      "Viennese Classical genius who carried melodic clarity, opera, and the piano concerto to unmatched perfection",
    ),
    bio: tx(
      md`
        Nacido en Salzburgo e instruido por su padre Leopold, asombró desde niño a las cortes de
        Viena, París, Londres e Italia, absorbiendo con naturalidad la cantabilidad operística
        italiana, la galantería francesa y el contrapunto alemán. Insatisfecho con la servidumbre
        del arzobispo de Salzburgo, rompió con la corte en 1781 y se estableció en **Viena** como
        músico independiente, viviendo de sus conciertos por suscripción, clases y encargos.

        En su última década —murió a los treinta y cinco años— escribió una sucesión asombrosa de
        obras maestras: óperas como *Las bodas de Fígaro*, *Don Giovanni* y *La flauta mágica*,
        veintisiete conciertos para piano, grandes sinfonías y dieciocho sonatas para teclado. En
        su escritura pianística, cristalina y teatral, cada voz respira como un personaje
        operístico; el brillante *Rondo Alla Turca* que cierra la *Sonata K. 331* (1783) resume
        su ingenio, pulso y gracia inconfundibles.
      `,
      md`
        Born in Salzburg and trained by his father Leopold, he astonished the courts of Vienna,
        Paris, London and Italy as a child prodigy, effortlessly absorbing Italian vocal grace,
        French elegance and German counterpoint. Restless under the Archbishop of Salzburg, he
        broke free in 1781 to live in **Vienna** as an independent artist, earning his living
        through subscription concerts, teaching and commissions.

        In his final decade—he died at thirty-five—he produced an astonishing stream of
        masterpieces: operas including *The Marriage of Figaro*, *Don Giovanni* and *The Magic
        Flute*, twenty-seven piano concertos, late symphonies and eighteen piano sonatas. At the
        keyboard his writing is translucent and theatrical, every line breathing like an operatic
        voice; the sparkling *Rondo Alla Turca* closing the *Sonata K. 331* (1783) captures his
        unmistakable wit and poise.
      `,
    ),
    works: [
      tx(
        "Sonata para piano n.º 11 en La mayor, K. 331 (1783)",
        "Piano Sonata No. 11 in A major, K. 331 (1783)",
      ),
      tx("Conciertos para piano n.º 20–27 (1785–1791)", "Piano Concertos Nos. 20–27 (1785–1791)"),
      tx(
        "Don Giovanni, K. 527 (1787) · Réquiem, K. 626 (1791)",
        "Don Giovanni, K. 527 (1787) · Requiem, K. 626 (1791)",
      ),
    ],
  },
  {
    id: "beethoven",
    name: tx("Ludwig van Beethoven", "Ludwig van Beethoven"),
    shortName: "Beethoven",
    portraitPosition: "50% 24%",
    born: 1770,
    died: 1827,
    origin: tx("Bonn, Alemania – Viena, Austria", "Bonn, Germany – Vienna, Austria"),
    period: "classical",
    secondaryPeriods: ["romantic"],
    styles: ["bagatelle"],
    aliases: ["beethoven", "ludwig van beethoven", "l van beethoven"],
    short: tx(
      "Compositor de Bonn afincado en Viena que, pese a su sordera progresiva, llevó las formas clásicas hasta el umbral del Romanticismo",
      "Bonn-born composer settled in Vienna who, despite progressive deafness, expanded Classical forms to the threshold of Romanticism",
    ),
    bio: tx(
      md`
        Formado en Bonn en el seno de una familia de músicos cortesanos, se trasladó en 1792 a
        **Viena**, donde estudió con Joseph Haydn y se impuso de inmediato como pianista
        improvisador de fuerza arrolladora. Hacia 1798 comenzó a perder el oído; lejos de
        apartarlo de la composición, la crisis (confesada en el *Testamento de Heiligenstadt*,
        1802) inauguró un período «heroico» de ambición sin precedentes.

        Beethoven transformó para siempre la escala y el peso dramático de la sinfonía, el
        cuarteto de cuerda y la sonata. Sus 32 sonatas para piano recorren toda su evolución y
        empujaron a los fabricantes de la época a construir instrumentos más amplios y robustos.
        Incluso en sus piezas breves —las bagatelas, entre ellas la celebrada *Para Elisa*
        (1810)— concentra una economía motívica y una intimidad que anuncian directamente el
        Romanticismo.
      `,
      md`
        Raised in Bonn in a family of court musicians, he moved to **Vienna** in 1792, studied
        with Joseph Haydn and quickly made his name as an improviser of volcanic force at the
        piano. Around 1798 he began losing his hearing; rather than silencing him, the crisis
        recorded in the *Heiligenstadt Testament* (1802) launched a "heroic" period of
        unprecedented scale.

        Beethoven permanently enlarged the drama and scope of the symphony, string quartet and
        sonata. His 32 piano sonatas trace his entire creative arc and pushed piano makers of the
        day toward stronger, wider-ranging instruments. Even in miniatures—his bagatelles,
        including *Für Elise* (1810)—he distilled motivic economy and intimacy that directly
        herald Romanticism.
      `,
    ),
    works: [
      tx(
        "Para Elisa, Bagatela en La menor, WoO 59 (1810)",
        "Für Elise, Bagatelle in A minor, WoO 59 (1810)",
      ),
      tx(
        "32 Sonatas para piano (Patética, Claro de luna, Appassionata…)",
        "32 Piano Sonatas (Pathétique, Moonlight, Appassionata…)",
      ),
      tx(
        "Sinfonías n.º 3 «Heroica», n.º 5 y n.º 9 (1804–1824)",
        "Symphonies Nos. 3 “Eroica”, 5 and 9 (1804–1824)",
      ),
    ],
  },
  {
    id: "mendelssohn",
    name: tx("Felix Mendelssohn", "Felix Mendelssohn"),
    shortName: "Mendelssohn",
    portraitPosition: "50% 26%",
    born: 1809,
    died: 1847,
    origin: tx("Hamburgo – Berlín – Leipzig, Alemania", "Hamburg – Berlin – Leipzig, Germany"),
    period: "romantic",
    styles: ["march"],
    aliases: ["mendelssohn", "felix mendelssohn", "felix mendelssohn bartholdy"],
    short: tx(
      "Romántico alemán de formación clásica, artífice del redescubrimiento de J. S. Bach y autor de *El sueño de una noche de verano*",
      "Classically grounded German Romantic who sparked the Bach revival and composed *A Midsummer Night's Dream*",
    ),
    bio: tx(
      md`
        Nacido en Hamburgo en el seno de una brillante familia intelectual y banquera de Berlín
        (nieto del filósofo Moses Mendelssohn), mostró una precocidad comparable a la de Mozart:
        con diecisiete años compuso la obertura para *El sueño de una noche de verano* y con
        veinte dirigió en Berlín la *Pasión según san Mateo* de J. S. Bach, devolviendo la obra
        del maestro barroco a la memoria europea.

        Compositor, pianista, director de la orquesta de la Gewandhaus y fundador del
        Conservatorio de **Leipzig**, combinó la fantasía romántica con un sentido clásico de la
        proporción y la claridad contrapuntística. En 1842 completó la música incidental de *El
        sueño de una noche de verano*, cuya jubilosa *Marcha nupcial* se volvió universal; sus
        *Canciones sin palabras* dieron además un modelo entrañable a la pieza lírica doméstica
        para piano.
      `,
      md`
        Born in Hamburg into a brilliant intellectual banking family in Berlin (grandson of the
        philosopher Moses Mendelssohn), he displayed Mozart-like precocity: at seventeen he wrote
        the *A Midsummer Night's Dream* overture, and at twenty he conducted Bach's *St Matthew
        Passion* in Berlin, restoring the Baroque master to European musical life.

        Composer, pianist, conductor of the Gewandhaus Orchestra and founder of the **Leipzig**
        Conservatory, he united Romantic imagination with Classical proportion and contrapuntal
        polish. In 1842 he completed the incidental music to *A Midsummer Night's Dream*,
        featuring the universal *Wedding March*; his *Songs Without Words* also set a beloved
        model for lyrical solo piano miniatures.
      `,
    ),
    works: [
      tx(
        "El sueño de una noche de verano, op. 61 · Marcha nupcial (1842)",
        "A Midsummer Night's Dream, Op. 61 · Wedding March (1842)",
      ),
      tx("Canciones sin palabras (1829–1845)", "Songs Without Words (1829–1845)"),
      tx(
        "Concierto para violín en Mi menor, op. 64 (1844)",
        "Violin Concerto in E minor, Op. 64 (1844)",
      ),
    ],
  },
  {
    id: "chopin",
    name: tx("Frédéric Chopin", "Frédéric Chopin"),
    shortName: "Chopin",
    portraitPosition: "55% 32%",
    born: 1810,
    died: 1849,
    origin: tx("Żelazowa Wola, Polonia – París, Francia", "Żelazowa Wola, Poland – Paris, France"),
    period: "romantic",
    styles: ["nocturne", "romantic-prelude"],
    aliases: ["chopin", "frederic chopin", "frédéric chopin", "fryderyk chopin"],
    short: tx(
      "El «poeta del piano» polaco afincado en París, maestro del nocturno, el *rubato* y las danzas nacionales polacas",
      "The Polish “poet of the piano” in Paris, master of the nocturne, *rubato*, and Polish national dances",
    ),
    bio: tx(
      md`
        Hijo de padre francés y madre polaca, se formó en Varsovia y partió hacia Europa
        occidental en 1830, justo antes del levantamiento polaco que le impediría regresar jamás
        a su patria. Establecido en **París**, encontró su espacio natural no en los grandes
        recitales multitudinarios sino en los salones íntimos, donde su sonido delicado, su
        [rubato](#glossary/rubato) sutil y su refinamiento armónico cautivaron a músicos y
        escritores (entre ellos George Sand, su compañera durante casi una década).

        Chopin consagró casi toda su obra al piano solo, descubriendo posibilidades inéditas de
        color, pedal y canto. Fundió la tradición de Bach y Mozart con el lirismo del
        [bel canto](#glossary/bel-canto) italiano y la memoria de Polonia (mazurcas, polonesas)
        en nocturnos, preludios, estudios, baladas y scherzos. Su *Nocturno op. 9 n.º 2* (1832)
        se convirtió al instante en el emblema del lirismo romántico.
      `,
      md`
        Born to a French father and Polish mother, he trained in Warsaw and left for Western
        Europe in 1830, just before the Polish uprising that barred him from ever returning home.
        Settling in **Paris**, he thrived not in cavernous concert halls but in intimate salons,
        where his nuanced touch, subtle [rubato](#glossary/rubato) and harmonic poise captivated
        musicians and writers—among them George Sand, his companion for nearly a decade.

        Chopin devoted almost his entire output to solo piano, uncovering fresh possibilities of
        color, pedaling and songfulness. He fused the craft of Bach and Mozart with Italian
        [bel canto](#glossary/bel-canto) lyricism and Polish memory (mazurkas, polonaises) across
        nocturnes, preludes, études, ballades and scherzos. His *Nocturne Op. 9 No. 2* (1832)
        instantly became the emblem of Romantic lyricism.
      `,
    ),
    works: [
      tx(
        "Nocturnos, op. 9 (n.º 2 en Mi♭ mayor, 1832)",
        "Nocturnes, Op. 9 (No. 2 in E♭ major, 1832)",
      ),
      tx("24 Preludios, op. 28 (1839)", "24 Preludes, Op. 28 (1839)"),
      tx(
        "Baladas, Estudios op. 10 y op. 25, Mazurcas y Polonesas",
        "Ballades, Études Opp. 10 & 25, Mazurkas and Polonaises",
      ),
    ],
  },
  {
    id: "debussy",
    name: tx("Claude Debussy", "Claude Debussy"),
    shortName: "Debussy",
    portraitPosition: "50% 28%",
    born: 1862,
    died: 1918,
    origin: tx("Saint-Germain-en-Laye – París, Francia", "Saint-Germain-en-Laye – Paris, France"),
    period: "impressionism",
    styles: ["piano-suite"],
    aliases: ["debussy", "claude debussy", "achille claude debussy"],
    short: tx(
      "Compositor francés que revolucionó la armonía moderna con color, escalas modales y una nueva sonoridad pianística en París",
      "French composer who revolutionized modern harmony with tone color, modal scales, and a new piano sonority in Paris",
    ),
    bio: tx(
      md`
        Ingresado con diez años en el Conservatorio de **París**, pronto se rebeló contra las
        normas académicas buscando «el placer como única regla». Ganó el Premio de Roma en 1884,
        pero el verdadero giro de su lenguaje llegó al contacto con los poetas simbolistas, el
        teatro de Maurice Maeterlinck y las músicas escuchadas en la Exposición Universal de
        París de 1889 (en especial el gamelán javanés).

        Aunque rechazaba la etiqueta de «impresionista», Debussy abrió la puerta a la música del
        siglo XX liberando la disonancia y tratando la armonía como luz y resonancia. Obras como
        *Preludio a la siesta de un fauno*, *La Mer* y sus ciclos para piano (*Suite bergamasque*,
        *Images*, *Preludios*) exigen un toque sin aristas y un oído finísimo para el pedal.
        *Clair de lune* (1890, revisado en 1905) sigue siendo una de las páginas más evocadoras
        del repertorio pianístico.
      `,
      md`
        Entering the **Paris** Conservatoire at ten, he soon rebelled against textbook rules,
        claiming "pleasure is the law." He won the Prix de Rome in 1884, yet the real turning
        point in his style came through Symbolist poetry, Maurice Maeterlinck's drama and the
        music heard at the 1889 Paris World's Fair—above all the Javanese gamelan.

        Though he disliked the label "Impressionist," Debussy opened the door to 20th-century
        music by emancipating dissonance and treating harmony as light and resonance. Works like
        *Prélude à l'après-midi d'un faune*, *La Mer* and his piano sets (*Suite bergamasque*,
        *Images*, *Préludes*) call for a velvet touch and an acute ear for pedaling. *Clair de
        lune* (1890, revised 1905) remains one of the most evocative pages in piano literature.
      `,
    ),
    works: [
      tx(
        "Suite bergamasque · Clair de lune (1890–1905)",
        "Suite bergamasque · Clair de lune (1890–1905)",
      ),
      tx(
        "Preludio a la siesta de un fauno (1894) · La Mer (1905)",
        "Prélude à l'après-midi d'un faune (1894) · La Mer (1905)",
      ),
      tx("Preludios, libros I y II (1910–1913)", "Préludes, Books I & II (1910–1913)"),
    ],
  },
  {
    id: "rachmaninoff",
    name: tx("Sergei Rachmaninoff", "Sergei Rachmaninoff"),
    shortName: "Rachmaninoff",
    portraitPosition: "50% 28%",
    born: 1873,
    died: 1943,
    origin: tx(
      "Semiónovo, Rusia – Beverly Hills, EE. UU.",
      "Semyonovo, Russia – Beverly Hills, USA",
    ),
    period: "romantic",
    styles: ["romantic-prelude"],
    aliases: [
      "rachmaninoff",
      "rachmaninov",
      "sergei rachmaninoff",
      "sergei rachmaninov",
      "serguei rajmaninov",
      "serguéï rajmáninov",
      "rajmaninov",
    ],
    short: tx(
      "Último gran maestro del Romanticismo ruso y pianista legendario, célebre por sus preludios, conciertos y resonancias de campanas",
      "Last great master of Russian Romanticism and legendary pianist, famed for his preludes, concertos, and bell-like sonorities",
    ),
    bio: tx(
      md`
        Formado en el Conservatorio de Moscú bajo la admiración de Chaikovski, ganó la gran
        medalla de oro con diecinueve años y compuso entonces su celebérrimo *Preludio en Do♯
        menor, op. 3 n.º 2* (1892), una pieza de solemnidad sombría e intensidad arrolladora que
        el público le pediría como bis durante toda su vida. Tras superar la crisis que siguió al
        estreno fallido de su Primera Sinfonía, alumbró el *Concierto n.º 2* (1901) y sus ciclos
        de preludios y *Études-Tableaux*.

        La Revolución rusa de 1917 lo empujó al exilio definitivo en Estados Unidos. Para
        sostener a su familia emprendió una carrera concertística vertiginosa que lo consagró
        como uno de los mayores pianistas del siglo XX, al precio de componer menos. Sus obras
        tardías (como la *Rapsodia sobre un tema de Paganini*) conservan intacta su huella:
        melodías largas de nostalgia honda, acordes resonantes como campanas rusas y una
        arquitectura pianística monumental.
      `,
      md`
        Trained at the Moscow Conservatory with Tchaikovsky's warm encouragement, he won the Great
        Gold Medal at nineteen and wrote his famous *Prelude in C♯ minor, Op. 3 No. 2* (1892)—a
        work of somber grandeur and surging power that audiences demanded as an encore for the
        rest of his life. Recovering from the collapse of his First Symphony's premiere, he wrote
        the *Second Piano Concerto* (1901), his cycles of preludes and the *Études-Tableaux*.

        The 1917 Russian Revolution drove him into permanent exile in the United States. To
        support his family he launched a relentless concert career that made him one of the 20th
        century's supreme pianists, leaving far less time to compose. His late works (including
        the *Rhapsody on a Theme of Paganini*) kept his signature intact: long nostalgic
        melodies, bell-like chords and monumental keyboard architecture.
      `,
    ),
    works: [
      tx("Preludio en Do♯ menor, op. 3 n.º 2 (1892)", "Prelude in C♯ minor, Op. 3 No. 2 (1892)"),
      tx(
        "Conciertos para piano n.º 2 (1901) y n.º 3 (1909)",
        "Piano Concertos Nos. 2 (1901) and 3 (1909)",
      ),
      tx(
        "Preludios op. 23 y op. 32 · Rapsodia sobre un tema de Paganini (1934)",
        "Preludes Opp. 23 & 32 · Rhapsody on a Theme of Paganini (1934)",
      ),
    ],
  },
  {
    id: "gardel",
    name: tx("Carlos Gardel", "Carlos Gardel"),
    shortName: "Gardel",
    portraitPosition: "52% 16%",
    born: 1890,
    died: 1935,
    origin: tx(
      "Toulouse, Francia – Buenos Aires, Argentina",
      "Toulouse, France – Buenos Aires, Argentina",
    ),
    period: "tango",
    styles: ["tango-cancion"],
    aliases: ["gardel", "carlos gardel"],
    short: tx(
      "Cantor y compositor criado en Buenos Aires que fundó el *tango canción* y llevó el género al disco y al cine internacional",
      "Buenos Aires–raised singer and composer who founded the *tango canción* and carried tango into records and world cinema",
    ),
    bio: tx(
      md`
        Nacido en Toulouse y criado desde los dos años en el barrio del Abasto de **Buenos
        Aires**, comenzó cantando canciones criollas en cafés y teatros hasta que en 1917 grabó
        *Mi noche triste*, inaugurando el **tango canción**: el tango dejaba de ser solo danza
        instrumental de arrabal para convertirse en relato cantado con alma dramática.

        Dotado de una voz de barítono de fraseo inigualable, conquistó Argentina, Uruguay, España
        y París, y protagonizó películas musicales en Francia y Estados Unidos junto al letrista
        **Alfredo Le Pera**. De esa colaboración nacieron himnos como *Volver*, *El día que me
        quieras* y *Por una cabeza* (1935), escrita para el filme *Tango Bar*. Su muerte en un
        accidente aéreo en Medellín en junio de 1935, en la cumbre de su fama, selló su estatura
        de leyenda del tango.
      `,
      md`
        Born in Toulouse and raised from age two in the Abasto neighborhood of **Buenos Aires**,
        he began singing criollo folk songs in cafés and theaters until his 1917 recording of
        *Mi noche triste* launched the **tango canción**, turning tango from an instrumental
        dance into a dramatic sung story.

        Blessed with a warm baritone and incomparable phrasing, he captivated Argentina, Uruguay,
        Spain and Paris, and starred in musical films in France and the United States alongside
        lyricist **Alfredo Le Pera**. Their partnership yielded classics like *Volver*, *El día
        que me quieras* and *Por una cabeza* (1935), written for the film *Tango Bar*. His death
        in a plane crash in Medellín in June 1935, at the height of his fame, cemented his place
        as the enduring icon of tango.
      `,
    ),
    works: [
      tx(
        "Por una cabeza (1935, con Alfredo Le Pera)",
        "Por una cabeza (1935, with Alfredo Le Pera)",
      ),
      tx(
        "Volver (1934) · El día que me quieras (1935)",
        "Volver (1934) · El día que me quieras (1935)",
      ),
      tx(
        "Mi noche triste (grabación fundacional, 1917)",
        "Mi noche triste (landmark recording, 1917)",
      ),
    ],
  },
  {
    id: "fats-waller",
    name: tx("Thomas «Fats» Waller", 'Thomas "Fats" Waller'),
    shortName: "Fats Waller",
    portraitPosition: "42% 18%",
    born: 1904,
    died: 1943,
    origin: tx("Nueva York, EE. UU.", "New York, USA"),
    period: "jazz",
    styles: ["stride"],
    aliases: ["fats waller", "thomas fats waller", "thomas waller", "waller"],
    short: tx(
      "Pianista, organista y compositor de Harlem que llevó el *stride piano* a su máxima brillantez rítmica y humorística",
      "Harlem pianist, organist, and composer who carried *stride piano* to its peak of rhythmic brilliance and wit",
    ),
    bio: tx(
      md`
        Hijo de un pastor baptista de **Harlem**, aprendió órgano en la iglesia de su padre y
        piano clásico de niño antes de quedar fascinado por el mundo nocturno del jazz
        neoyorquino. A los dieciséis años se convirtió en discípulo predilecto de James P. Johnson
        —el patriarca del [stride](#glossary/stride)— y pronto dominó tanto los teatros de cine
        mudo (al órgano) como las *rent parties* y los estudios de grabación.

        Detrás de su humor desbordante como cantante y animador había un pianista de técnica
        prodigiosa, manos enormes y un pulso de [swing](#glossary/swing) inquebrantable, admirado
        por toda la historia del jazz. Compuso estándares eternos (*Ain't Misbehavin'*,
        *Honeysuckle Rose*, *Jitterbug Waltz*) y dejó grabaciones instrumentales chispeantes como
        *Passwonky* (1936), escaparate perfecto de su velocidad, limpieza y picardía rítmica.
      `,
      md`
        The son of a Baptist minister in **Harlem**, he learned organ at his father's church and
        classical piano as a boy before falling in love with New York's jazz nightlife. At
        sixteen he became the star protégé of James P. Johnson—the patriarch of
        [stride](#glossary/stride)—and soon ruled silent-movie organs, rent parties and recording
        studios alike.

        Behind his exuberant humor as a singer and entertainer stood a pianist of astonishing
        technique, huge hands and an unshakeable [swing](#glossary/swing) pulse admired across
        jazz history. He composed timeless standards (*Ain't Misbehavin'*, *Honeysuckle Rose*,
        *Jitterbug Waltz*) and cut sparkling instrumentals like *Passwonky* (1936), a showcase of
        his speed, clarity and rhythmic wit.
      `,
    ),
    works: [
      tx("Passwonky (1936)", "Passwonky (1936)"),
      tx(
        "Ain't Misbehavin' (1929) · Honeysuckle Rose (1929)",
        "Ain't Misbehavin' (1929) · Honeysuckle Rose (1929)",
      ),
      tx(
        "Handful of Keys (1929) · Jitterbug Waltz (1942)",
        "Handful of Keys (1929) · Jitterbug Waltz (1942)",
      ),
    ],
  },
  {
    id: "thelonious-monk",
    name: tx("Thelonious Monk", "Thelonious Monk"),
    shortName: "Monk",
    portraitPosition: "66% 24%",
    born: 1917,
    died: 1982,
    origin: tx("Rocky Mount – Nueva York, EE. UU.", "Rocky Mount – New York, USA"),
    period: "jazz",
    styles: ["bebop", "stride"],
    aliases: ["thelonious monk", "monk", "thelonious sphere monk"],
    short: tx(
      "Pianista y compositor clave en el nacimiento del *bebop*, célebre por sus disonancias angulares, silencios y ecos del *stride*",
      "Pianist and composer pivotal to the birth of *bebop*, renowned for angular dissonances, silences, and echoes of *stride*",
    ),
    bio: tx(
      md`
        Nacido en Carolina del Norte y criado en Manhattan (San Juan Hill), aprendió a tocar de
        oído observando a su hermana antes de sumergirse en el circuito de clubes neoyorquinos. A
        comienzos de los años cuarenta, como pianista residente en **Minton's Playhouse**
        (Harlem), fue uno de los arquitectos del [bebop](#glossary/bebop) junto a Dizzy
        Gillespie, Charlie Parker y Kenny Clarke.

        Durante años fue considerado un excéntrico incomprendido, pero su voz acabó siendo una de
        las más influyentes del siglo XX: compuso estándares indispensables (*'Round Midnight*,
        *Blue Monk*, *Straight, No Chaser*) y creó un estilo pianístico inconfundible hecho de
        silencios elocuentes, [clusters](#glossary/cluster) de segunda menor,
        [escala de tonos enteros](#glossary/whole-tone-scale), ritmos desplazados y un vínculo
        directo con el [stride](#glossary/stride) de Harlem. En su álbum *Solo Monk* (1965)
        reinterpreta estándares clásicos como *Dinah* e *I'm Confessin' That I Love You* con una
        mezcla única de ironía, arquitectura armónica y ternura.
      `,
      md`
        Born in North Carolina and raised in Manhattan's San Juan Hill, he taught himself by ear
        watching his sister before entering New York's club scene. In the early 1940s, as house
        pianist at Harlem's **Minton's Playhouse**, he helped architect [bebop](#glossary/bebop)
        alongside Dizzy Gillespie, Charlie Parker and Kenny Clarke.

        Long dismissed as an eccentric outsider, he became one of the 20th century's most
        influential jazz voices: he wrote essential standards (*'Round Midnight*, *Blue Monk*,
        *Straight, No Chaser*) and forged an unmistakable piano style built on eloquent silences,
        minor-second [clusters](#glossary/cluster), the
        [whole-tone scale](#glossary/whole-tone-scale), displaced accents and a direct line back to
        Harlem [stride](#glossary/stride). On his landmark album *Solo Monk* (1965), he recasts
        classic standards like *Dinah* and *I'm Confessin' That I Love You* with a singular blend
        of wit, harmonic architecture and warmth.
      `,
    ),
    works: [
      tx(
        "Solo Monk (1965: Dinah, I'm Confessin' That I Love You…)",
        "Solo Monk (1965: Dinah, I'm Confessin' That I Love You…)",
      ),
      tx("'Round Midnight (1944) · Blue Monk (1954)", "'Round Midnight (1944) · Blue Monk (1954)"),
      tx(
        "Brilliant Corners (1957) · Monk's Music (1957)",
        "Brilliant Corners (1957) · Monk's Music (1957)",
      ),
    ],
  },
];

const BY_ID = new Map<string, Musician>(MUSICIANS.map((musician) => [musician.id, musician]));

export function musicianById(id: string): Musician | undefined {
  return BY_ID.get(id);
}

/** Public-domain portrait URL for `musician` (served offline from `public/musicians/`). */
export function portraitUrl(musician: Musician): string {
  return `${import.meta.env.BASE_URL}musicians/${musician.id}.jpg`;
}

/** Musicians whose primary period is `period`, in chronological order by birth year. */
export function musiciansOfPeriod(period: PeriodId): Musician[] {
  return MUSICIANS.filter((musician) => musician.period === period);
}
