import { parseNumeral } from "@/features/harmony/notation";
import { md, tx } from "../text";
import type { Section } from "../topics";

const numeralOf = (numeral: string | null) => (numeral ? parseNumeral(numeral) : null);

export const chromatic: Section = {
  id: "chromatic",
  title: tx("Armonía cromática", "Chromatic harmony"),
  summary: tx(
    "Los acordes con notas de fuera de la tonalidad: dominantes secundarias, préstamos, napolitana, sextas aumentadas, el seis-cuatro cadencial y los acordes alterados del jazz.",
    "Chords with notes from outside the key: secondary dominants, borrowed chords, the Neapolitan, augmented sixths, the cadential six-four and the altered chords of jazz.",
  ),
  topics: [
    {
      id: "chromatic.secondary",
      title: tx("Dominantes secundarias", "Secondary dominants"),
      body: tx(
        md`
          Cualquier acorde mayor o menor de la tonalidad puede tener por un momento **su propia
          dominante**: es una **dominante secundaria** (o aplicada), y se escribe con una barra:
          \`V/V\` es «la dominante de la dominante». En Do mayor, \`V7/V\` es Re Fa♯ La Do (\`D7\`),
          que lleva a Sol; \`V7/IV\` es Do Mi Sol Si♭ (\`C7\`), que lleva a Fa.

          - Se reconocen por una alteración que es la **sensible del acorde al que van**: el Fa♯ de
            \`V/V\` sube a Sol, el Do♯ de \`V/ii\` sube a Re.
          - También hay **séptimas disminuidas secundarias**: \`viio7/V\` (Fa♯ La Do Mi♭) lleva a
            Sol igual que \`V7/V\`.
          - Llevan cifras de inversión como cualquier acorde: \`V65/V\` es \`D7/F#\`.

          Destacar así un grado sin cambiar de tonalidad se llama **tonicización**. Si la nueva
          tonalidad se asienta, con su cadencia, ya es una [modulación](#modulation.tonicization).
          En el análisis, las dominantes secundarias se pintan de rojo: su función es de dominante,
          aunque sea de otro grado.
        `,
        md`
          Any major or minor chord of the key can briefly have **its own dominant**: a
          **secondary** (or applied) **dominant**, written with a slash: \`V/V\` is "the dominant
          of the dominant". In C major, \`V7/V\` is D F♯ A C (\`D7\`), which leads to G; \`V7/IV\`
          is C E G B♭ (\`C7\`), which leads to F.

          - They show up through an accidental that is the **leading tone of the chord they go
            to**: the F♯ of \`V/V\` rises to G, the C♯ of \`V/ii\` rises to D.
          - There are **secondary diminished sevenths** too: \`viio7/V\` (F♯ A C E♭) leads to G
            just as \`V7/V\` does.
          - They take inversion figures as any chord: \`V65/V\` is \`D7/F#\`.

          Stressing a degree this way without changing key is called **tonicization**. If the
          new key settles, with its cadence, it is a [modulation](#modulation.tonicization). In the
          analysis secondary dominants are painted red: their function is dominant, even if of
          another degree.
        `,
      ),
      examples: [
        {
          notes: "C3 G4 C5 E5 =I ^C, C3 G4 Bb4 E5 =V7/IV ^C7, F3:2 F4:2 A4:2 F5:2 =IV ^F",
          key: "C major",
          caption: tx(
            "`V7/IV`: el Si♭ convierte la tónica en la dominante de Fa.",
            "`V7/IV`: B♭ turns the tonic into the dominant of F.",
          ),
        },
        {
          notes:
            "C3 G4 C5 E5 =I ^C, F#3 A4 C5 D5 =V65/V ^D7/F#, G3 G4 B4 D5 =V ^G, C3:2 G4:2 C5:2 E5:2 =I ^C",
          key: "C major",
          caption: tx(
            "`V65/V`: el Fa♯ del bajo es la sensible de Sol.",
            "`V65/V`: the F♯ in the bass is the leading tone of G.",
          ),
        },
      ],
      find: { chord: (numeral) => (numeralOf(numeral)?.of.length ?? 0) > 0 },
    },
    {
      id: "chromatic.mixture",
      title: tx("Intercambio modal", "Modal mixture"),
      body: tx(
        md`
          Una tonalidad mayor puede **tomar prestados** acordes de su homónima menor: es el
          **intercambio modal** (o mezcla). Traen el color oscuro del menor sin cambiar de
          tonalidad. Los más comunes, en Do mayor:

          | Grado | Acorde | Nota prestada |
          | --- | --- | --- |
          | \`iv\` | \`Fm\` | La♭ |
          | \`iiø7\` | \`Dø7\` | La♭ |
          | \`bVI\` | \`Ab\` | La♭, Mi♭ |
          | \`bIII\` | \`Eb\` | Mi♭, Si♭ |
          | \`bVII\` | \`Bb\` | Si♭ |

          El ♭ delante del grado dice que su fundamental está rebajada respecto a la escala
          mayor. La nota prestada más típica es el **sexto grado rebajado** (La♭ en Do), que
          tiende a bajar al quinto.

          En sentido contrario, una pieza en menor puede acabar en un acorde de tónica **mayor**:
          es la **tercera de picardía**, muy del Barroco.
        `,
        md`
          A major key can **borrow** chords from its parallel minor: this is **modal mixture**.
          They bring the darker colour of minor without changing key. The commonest, in C major:

          | Numeral | Chord | Borrowed note |
          | --- | --- | --- |
          | \`iv\` | \`Fm\` | A♭ |
          | \`iiø7\` | \`Dø7\` | A♭ |
          | \`bVI\` | \`Ab\` | A♭, E♭ |
          | \`bIII\` | \`Eb\` | E♭, B♭ |
          | \`bVII\` | \`Bb\` | B♭ |

          The ♭ before the numeral says its root is lowered from the major scale. The most
          typical borrowed note is the **lowered sixth degree** (A♭ in C), which tends to fall
          to the fifth.

          The other way round, a piece in minor may end on a **major** tonic chord: the
          **Picardy third**, a Baroque favourite.
        `,
      ),
      examples: [
        {
          notes: "C3 G4 C5 E5 =I ^C, F3 Ab4 C5 F5 =iv ^Fm, C3:2 G4:2 C5:2 E5:2 =I ^C",
          key: "C major",
          caption: tx(
            "`iv` en mayor: el La♭ prestado baja a Sol.",
            "`iv` in major: the borrowed A♭ falls to G.",
          ),
        },
        {
          notes:
            "C3 G3 E4 C5 =I ^C, Ab2 C4 Eb4 C5 =bVI ^Ab, G2 B3 G4 D5 =V ^G, C3:2 C4:2 G4:2 E5:2 =I ^C",
          key: "C major",
          caption: tx("`bVI` antes de la dominante.", "`bVI` before the dominant."),
        },
      ],
      find: {
        chord: (numeral, _symbol, key) => {
          const parsed = numeralOf(numeral);
          if (!parsed || parsed.of.length > 0) return false;
          if (parsed.accidental === "♭" && ["III", "VI", "VII"].includes(parsed.base)) return true;
          return (
            key.endsWith("major") &&
            (parsed.base === "iv" || (parsed.base === "ii" && parsed.quality === "ø"))
          );
        },
      },
    },
    {
      id: "chromatic.neapolitan",
      title: tx("La sexta napolitana", "The Neapolitan sixth"),
      body: tx(
        md`
          La **sexta napolitana** (\`N6\`) es el acorde **mayor sobre el segundo grado rebajado**,
          casi siempre en primera inversión: en La menor, Si♭ Re Fa con Re en el bajo
          (\`Bb/D\`). Es un acorde de subdominante: va a la dominante, a menudo pasando por el
          [seis-cuatro cadencial](#chromatic.cadential64).

          Su sonido está en el **♭2** (Si♭ en La menor), que baja a la sensible (Sol♯) por una 3ª
          disminuida. Es más común en menor, pero aparece en mayor por intercambio modal. Algunos
          análisis lo escriben \`bII6\`.
        `,
        md`
          The **Neapolitan sixth** (\`N6\`) is the **major chord on the lowered second degree**,
          nearly always in first inversion: in A minor, B♭ D F with D in the bass (\`Bb/D\`). It
          is a subdominant chord: it goes to the dominant, often through the [cadential
          six-four](#chromatic.cadential64).

          Its sound lies in the **♭2** (B♭ in A minor), which falls to the leading tone (G♯) by a
          diminished 3rd. It is commonest in minor, but appears in major through mixture. Some
          analyses write it \`bII6\`.
        `,
      ),
      examples: [
        {
          notes:
            "A2 A4 C5 E5 =i ^Am, D3 Bb4 D5 F5 =N6 ^Bb/D, E3 G#4 B4 E5 =V ^E, A2:2 A4:2 C5:2 E5:2 =i ^Am",
          key: "A minor",
          caption: tx("`N6` en La menor: el Si♭ baja a Sol♯.", "`N6` in A minor: B♭ falls to G♯."),
        },
      ],
      find: {
        chord: (numeral) => {
          const parsed = numeralOf(numeral);
          if (!parsed || parsed.of.length > 0) return false;
          return (
            parsed.base === "N" ||
            (parsed.accidental === "♭" && parsed.base === "II" && !parsed.figures.includes("7"))
          );
        },
      },
    },
    {
      id: "chromatic.augmented",
      title: tx("Sextas aumentadas", "Augmented sixths"),
      body: tx(
        md`
          Las **sextas aumentadas** son acordes de subdominante con dos notas cromáticas que se
          abren hacia la dominante: el **♭6** en el bajo (Fa en La menor) y el **♯4** arriba
          (Re♯). Entre ellas hay una 6ª aumentada, que se abre a la octava sobre el V (Mi–Mi).
          Hay tres, que se nombran por países y se diferencian en su cuarta nota:

          | Acorde | Notas | En La menor |
          | --- | --- | --- |
          | Italiana (\`It6\`) | ♭6, 1, ♯4 | Fa La Re♯ |
          | Francesa (\`Fr43\`) | ♭6, 1, 2, ♯4 | Fa La Si Re♯ |
          | Alemana (\`Ger65\`) | ♭6, 1, ♭3, ♯4 | Fa La Do Re♯ |

          La alemana suena como un acorde de séptima de dominante (\`F7\`), y por eso sirve para
          [modular enarmónicamente](#modulation.enharmonic). Al ir directa al V haría quintas
          paralelas (Fa–Do → Mi–Si), así que suele pasar antes por el
          [seis-cuatro cadencial](#chromatic.cadential64).
        `,
        md`
          **Augmented sixths** are subdominant chords with two chromatic notes that open out to
          the dominant: the **♭6** in the bass (F in A minor) and the **♯4** above (D♯). Between
          them lies an augmented 6th, which opens to the octave on V (E–E). There are three,
          named after countries and told apart by their fourth note:

          | Chord | Notes | In A minor |
          | --- | --- | --- |
          | Italian (\`It6\`) | ♭6, 1, ♯4 | F A D♯ |
          | French (\`Fr43\`) | ♭6, 1, 2, ♯4 | F A B D♯ |
          | German (\`Ger65\`) | ♭6, 1, ♭3, ♯4 | F A C D♯ |

          The German sounds like a dominant seventh chord (\`F7\`), which is why it serves to
          [modulate enharmonically](#modulation.enharmonic). Going straight to V it would make
          parallel fifths (F–C → E–B), so it usually passes through the [cadential
          six-four](#chromatic.cadential64) first.
        `,
      ),
      examples: [
        {
          notes:
            "F3:2 A3:2 A4:2 D#5:2 =It6, E3:2 G#3:2 B4:2 E5:2 =V ^E | F3:2 B3:2 A4:2 D#5:2 =Fr43, E3:2 B3:2 G#4:2 E5:2 =V ^E | F3:2 A3:2 C5:2 D#5:2 =Ger65, E3:2 A3:2 C5:2 E5:2 =Cad64 ^Am/E, E3:2 G#3:2 B4:2 E5:2 =V ^E",
          key: "A minor",
          caption: tx(
            "Italiana, francesa y alemana en La menor: Fa y Re♯ se abren a la octava Mi–Mi.",
            "Italian, French and German in A minor: F and D♯ open out to the octave E–E.",
          ),
          tempo: 80,
        },
      ],
      find: {
        chord: (numeral) => ["It", "Fr", "Ger"].includes(numeralOf(numeral)?.base ?? ""),
      },
    },
    {
      id: "chromatic.cadential64",
      title: tx("El seis-cuatro cadencial", "The cadential six-four"),
      body: tx(
        md`
          Antes de una cadencia aparece a menudo el acorde de tónica en **segunda inversión**,
          con la dominante en el bajo: el **seis-cuatro cadencial** (\`Cad64\`). Aunque tiene las
          notas de I, su función es de **dominante**: es el V con dos
          [apoyaturas](#tones.appoggiatura). Sobre el bajo Sol, la 6ª (Mi) baja a la 5ª (Re) y la
          4ª (Do) baja a la 3ª (Si): «6–5, 4–3».

          Cae en tiempo fuerte, y el V llega en el siguiente. Por eso el análisis lo escribe
          \`Cad64\` y no \`I64\`.
        `,
        md`
          Before a cadence there often comes the tonic chord in **second inversion**, with the
          dominant in the bass: the **cadential six-four** (\`Cad64\`). Though it has the notes of
          I, its function is **dominant**: it is V with two [appoggiaturas](#tones.appoggiatura).
          Over the bass G, the 6th (E) falls to the 5th (D) and the 4th (C) falls to the 3rd (B):
          "6–5, 4–3".

          It falls on a strong beat, and V arrives on the next. That is why the analysis writes it
          \`Cad64\` rather than \`I64\`.
        `,
      ),
      examples: [
        {
          notes:
            "F3 A4 D5 F5 =ii6 ^Dm/F, G3 G4 C5 E5 =Cad64 ^C/G, G3 G4 B4 D5 =V ^G, C3:2 G4:2 C5:2 E5:2 =I ^C",
          key: "C major",
          caption: tx(
            "`Cad64` – `V`: Mi baja a Re y Do a Si sobre el mismo bajo.",
            "`Cad64` – `V`: E falls to D and C to B over the same bass.",
          ),
        },
      ],
      find: { chord: (numeral) => numeralOf(numeral)?.base === "Cad" },
    },
    {
      id: "chromatic.altered",
      title: tx("Acordes alterados y jazz", "Altered chords and jazz"),
      body: tx(
        md`
          El jazz, el tango y el Romanticismo tardío colorean la dominante con notas alteradas:

          - **Quinta aumentada** (\`V+\`, \`G7#5\`): la quinta sube por semitono hacia la tercera
            de la tónica.
          - **Novenas alteradas** (\`G7b9\`, \`G7#9\`): la 9ª rebajada o elevada sobre un V7; el
            \`7b9\` sin la fundamental es una séptima disminuida.
          - **Suspensiones** (\`G7sus4\`): la 4ª en lugar de la 3ª, sola o antes de bajar a ella.
          - **Sustitución tritonal**: un \`V7\` puede cambiarse por el acorde de séptima de
            dominante a un tritono (\`Db7\` en lugar de \`G7\` en Do). Los dos comparten el tritono
            entre su 3ª y su 7ª (Fa y Si = Do♭), y el bajo baja por semitono a la tónica. El análisis
            lo escribe \`bII7\`.
          - El enlace **ii–V–I** (\`Dm7 G7 Cmaj7\`) es la célula básica de la armonía de jazz,
            casi siempre con séptimas en todos los acordes.

          En el stride de Passwonky, el bajo alterna con acordes de séptima y de sexta en el
          registro medio; ver [Texturas](#form.textures).
        `,
        md`
          Jazz, tango and late Romanticism colour the dominant with altered notes:

          - **Augmented fifth** (\`V+\`, \`G7#5\`): the fifth rises by half step towards the
            tonic's third.
          - **Altered ninths** (\`G7b9\`, \`G7#9\`): the 9th lowered or raised over a V7; a
            \`7b9\` without its root is a diminished seventh.
          - **Suspensions** (\`G7sus4\`): the 4th instead of the 3rd, alone or before falling to
            it.
          - **Tritone substitution**: a \`V7\` can be swapped for the dominant seventh a tritone
            away (\`Db7\` instead of \`G7\` in C). Both share the tritone between their 3rd and
            7th (F and B = C♭), and the bass falls by half step to the tonic. The analysis writes
            it \`bII7\`.
          - The **ii–V–I** progression (\`Dm7 G7 Cmaj7\`) is the basic cell of jazz harmony,
            nearly always with sevenths on every chord.

          In Passwonky's stride, the bass alternates with seventh and sixth chords in the middle
          register; see [Textures](#form.textures).
        `,
      ),
      examples: [
        {
          notes:
            "D3 F4 A4 C5 =ii7 ^Dm7, G2 F4 G4 B4 =V7 ^G7, C3:2 E4:2 G4:2 B4:2 =I7 ^Cmaj7 | D3 F4 A4 C5 =ii7 ^Dm7, Db3 F4 Ab4 Cb5 =bII7 ^Db7, C3:2 E4:2 G4:2 B4:2 =I7 ^Cmaj7",
          key: "C major",
          caption: tx(
            "ii–V–I, y el mismo con sustitución tritonal: `Db7` en lugar de `G7`.",
            "ii–V–I, and the same with a tritone substitution: `Db7` instead of `G7`.",
          ),
        },
      ],
      find: {
        chord: (numeral, symbol) => {
          const parsed = numeralOf(numeral);
          const tritone =
            parsed?.accidental === "♭" && parsed.base === "II" && parsed.figures.includes("7");
          return parsed?.quality === "+" || tritone || /b9|#9|#5|b5|sus/.test(symbol);
        },
      },
    },
  ],
  questions: [
    {
      topic: "chromatic.secondary",
      prompt: tx("¿Qué es una dominante secundaria?", "What is a secondary dominant?"),
      options: [
        tx(
          "La dominante de un grado que no es la tónica",
          "The dominant of a degree other than the tonic",
        ),
        tx(
          "Un segundo acorde de dominante en la misma cadencia",
          "A second dominant chord in the same cadence",
        ),
        tx("El V en primera inversión", "V in first inversion"),
        tx("El acorde sobre el segundo grado", "The chord on the second degree"),
      ],
      explanation: tx(
        "Como `V/V` o `V7/IV`: tonicizan un momento otro grado sin cambiar de tonalidad.",
        "As `V/V` or `V7/IV`: they briefly tonicize another degree without changing key.",
      ),
    },
    {
      topic: "chromatic.secondary",
      prompt: tx(
        "¿Qué alteración suele delatar una dominante secundaria?",
        "Which accidental usually gives a secondary dominant away?",
      ),
      options: [
        tx("La sensible del acorde al que va", "The leading tone of the chord it goes to"),
        tx("Un bemol en el bajo", "A flat in the bass"),
        tx("La quinta aumentada", "An augmented fifth"),
        tx("Ninguna: es diatónica", "None: it is diatonic"),
      ],
      explanation: tx(
        "En Do mayor, el Fa♯ de `V/V` sube a Sol; el Do♯ de `V/ii` sube a Re.",
        "In C major, the F♯ of `V/V` rises to G; the C♯ of `V/ii` rises to D.",
      ),
    },
    {
      topic: "chromatic.mixture",
      prompt: tx("¿Qué es la tercera de picardía?", "What is a Picardy third?"),
      options: [
        tx(
          "Acabar una pieza en menor con el acorde de tónica mayor",
          "Ending a piece in minor on a major tonic chord",
        ),
        tx("Una tercera añadida a un acorde de quinta", "A third added to a bare fifth"),
        tx("El acorde sobre el tercer grado rebajado", "The chord on the lowered third degree"),
        tx("Una cadencia que acaba en el III", "A cadence ending on III"),
      ],
      explanation: tx(
        "La tercera del acorde final se eleva: en La menor, un final en La mayor.",
        "The final chord's third is raised: in A minor, an ending on A major.",
      ),
    },
    {
      topic: "chromatic.neapolitan",
      prompt: tx("¿Qué es la sexta napolitana?", "What is the Neapolitan sixth?"),
      options: [
        tx(
          "El acorde mayor sobre el segundo grado rebajado, en primera inversión",
          "The major chord on the lowered second degree, in first inversion",
        ),
        tx(
          "El acorde de sexto grado con la sexta añadida",
          "The sixth-degree chord with an added sixth",
        ),
        tx("Una sexta aumentada sin quinta", "An augmented sixth without its fifth"),
        tx("El IV con la sexta en el bajo", "IV with its sixth in the bass"),
      ],
      explanation: tx(
        "En La menor, Si♭ Re Fa con Re en el bajo. Es de subdominante y va a la dominante.",
        "In A minor, B♭ D F with D in the bass. It is a subdominant chord leading to the dominant.",
      ),
    },
    {
      topic: "chromatic.augmented",
      prompt: tx(
        "¿En qué se diferencian las sextas aumentadas italiana, francesa y alemana?",
        "How do the Italian, French and German augmented sixths differ?",
      ),
      options: [
        tx(
          "En su cuarta nota: ninguna, el 2º grado o el ♭3",
          "In their fourth note: none, the 2nd degree or ♭3",
        ),
        tx("En la nota del bajo", "In their bass note"),
        tx("En el acorde al que resuelven", "In the chord they resolve to"),
        tx("En su inversión", "In their inversion"),
      ],
      explanation: tx(
        "Las tres tienen ♭6, tónica y ♯4. La francesa añade el 2º grado y la alemana el ♭3.",
        "All three have ♭6, the tonic and ♯4. The French adds the 2nd degree and the German ♭3.",
      ),
    },
    {
      topic: "chromatic.cadential64",
      prompt: tx(
        "¿Qué función tiene el seis-cuatro cadencial?",
        "What function does the cadential six-four have?",
      ),
      options: [
        tx("Dominante: es el V con dos apoyaturas", "Dominant: it is V with two appoggiaturas"),
        tx("Tónica: es el I en segunda inversión", "Tonic: it is I in second inversion"),
        tx("Subdominante", "Subdominant"),
        tx("Ninguna: es un acorde de paso", "None: it is a passing chord"),
      ],
      explanation: tx(
        "Sobre el bajo de dominante, la 6ª baja a la 5ª y la 4ª a la 3ª: «6–5, 4–3».",
        'Over the dominant bass, the 6th falls to the 5th and the 4th to the 3rd: "6–5, 4–3".',
      ),
    },
    {
      topic: "chromatic.altered",
      prompt: tx("¿Qué es la sustitución tritonal?", "What is a tritone substitution?"),
      options: [
        tx(
          "Cambiar un V7 por el séptima de dominante a un tritono",
          "Swapping a V7 for the dominant seventh a tritone away",
        ),
        tx("Cambiar la tónica por su relativa", "Swapping the tonic for its relative"),
        tx("Añadir un tritono a cualquier acorde", "Adding a tritone to any chord"),
        tx("Subir la quinta del V un semitono", "Raising V's fifth by a half step"),
      ],
      explanation: tx(
        "`Db7` en lugar de `G7` en Do: comparten Fa y Si (Do♭), y el bajo baja por semitono a Do.",
        "`Db7` instead of `G7` in C: they share F and B (C♭), and the bass falls by half step to C.",
      ),
    },
  ],
};
