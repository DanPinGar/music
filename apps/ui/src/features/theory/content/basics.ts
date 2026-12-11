import { md, tx } from "../text";
import type { Section } from "../topics";

export const basics: Section = {
  id: "basics",
  title: tx("Fundamentos", "Fundamentals"),
  summary: tx(
    "Las notas y sus nombres, los intervalos y el compás: el vocabulario de todo lo demás.",
    "Notes and their names, intervals and metre: the vocabulary of everything else.",
  ),
  topics: [
    {
      id: "basics.notes",
      title: tx("Notas y alteraciones", "Notes and accidentals"),
      body: tx(
        md`
          Las siete notas tienen dos nombres: **Do Re Mi Fa Sol La Si** en solfeo y
          **C D E F G A B** en letras. El cifrado americano usa siempre las letras (\`Am\` es La
          menor, \`Bb7\` es Si♭ con séptima); Segno nombra las tonalidades en solfeo en español y
          en letras en inglés.

          Entre dos notas vecinas hay un **tono**, salvo entre **Mi–Fa** y **Si–Do**, donde hay un
          **semitono**: en el teclado no hay tecla negra entre ellas.

          Las **alteraciones** cambian la altura de una nota: **♯** (sostenido) la sube un
          semitono, **♭** (bemol) la baja, **♮** (becuadro) quita la alteración que tenía, y **𝄪**
          y **𝄫** la suben o bajan dos semitonos. En la partitura, una alteración escrita vale
          hasta el final del compás, solo en esa octava; las de la **armadura** valen siempre.

          Dos nombres para el mismo sonido son **enarmónicos**: Fa♯ y Sol♭, Si♯ y Do. El nombre
          no da igual: lo decide la tonalidad y la función de la nota. En La menor la sensible es
          Sol♯ (la séptima nota, que sube a La), nunca La♭.

          Las octavas se numeran desde Do: el **Do central** es Do4 (C4), y el La de 440 Hz es
          La4.
        `,
        md`
          The seven notes have two kinds of names: **C D E F G A B** in letters and
          **Do Re Mi Fa Sol La Si** in solfège, as Spanish musicians call them. Chord symbols
          always use letters (\`Am\` is A minor, \`Bb7\` is B♭ seventh); Segno names keys in
          solfège in Spanish and in letters in English.

          Between two neighbouring notes there is a **whole step**, except between **E–F** and
          **B–C**, where there is a **half step**: on the keyboard there is no black key between
          them.

          **Accidentals** change a note's pitch: **♯** (sharp) raises it a half step, **♭** (flat)
          lowers it, **♮** (natural) takes away the accidental it had, and **𝄪** and **𝄫** raise
          or lower it two half steps. In a score, a written accidental lasts to the end of the
          bar, in that octave only; those of the **key signature** last throughout.

          Two names for the same sound are **enharmonic**: F♯ and G♭, B♯ and C. The name
          matters: the key and the note's function decide it. In A minor the leading tone is G♯
          (the seventh note, which rises to A), never A♭.

          Octaves are numbered from C: **middle C** is C4, and the 440 Hz A is A4.
        `,
      ),
      examples: [
        {
          notes: "C4, D4, E4, F4, G4, A4, B4, C5:2",
          names: true,
          caption: tx(
            "La escala de Do: semitono entre Mi–Fa y entre Si–Do, tono en las demás.",
            "The C scale: a half step between E–F and B–C, a whole step elsewhere.",
          ),
          labels: [null, "T", "T", "S", "T", "T", "T", "S"].map((step) =>
            step === null ? null : step === "T" ? tx("T", "W") : tx("S", "H"),
          ),
        },
        {
          notes: "F#4:2, Gb4:2 | B#3:2, C4:2",
          names: true,
          staves: "treble",
          caption: tx(
            "Enarmonía: Fa♯ y Sol♭, Si♯ y Do suenan igual y se escriben distinto.",
            "Enharmonics: F♯ and G♭, B♯ and C sound the same and are written differently.",
          ),
        },
      ],
    },
    {
      id: "basics.intervals",
      title: tx("Intervalos", "Intervals"),
      body: tx(
        md`
          Un **intervalo** es la distancia entre dos notas. Se nombra con dos datos:

          1. **El número**: cuántas notas abarca, contando las dos. Do–Mi es una **3ª** (Do, Re,
             Mi); Do–Sol una **5ª**.
          2. **La especie**: cuántos semitonos tiene. Las 2ª, 3ª, 6ª y 7ª son **mayores** o
             **menores**; las 4ª, 5ª y 8ª son **justas**. Un semitono más que mayor o justa la
             hace **aumentada**; uno menos que menor o justa, **disminuida**.

          | Intervalo | Semitonos | Ejemplo |
          | --- | --- | --- |
          | 2ª menor / mayor | 1 / 2 | Mi–Fa / Do–Re |
          | 3ª menor / mayor | 3 / 4 | La–Do / Do–Mi |
          | 4ª justa | 5 | Do–Fa |
          | 4ª aumentada / 5ª disminuida (tritono) | 6 | Fa–Si / Si–Fa |
          | 5ª justa | 7 | Do–Sol |
          | 6ª menor / mayor | 8 / 9 | Mi–Do / Do–La |
          | 7ª menor / mayor | 10 / 11 | Sol–Fa / Do–Si |
          | 8ª justa | 12 | Do–Do |

          Al **invertir** un intervalo (subir la nota grave una octava) los números suman 9 y la
          especie se da la vuelta: una 3ª mayor se vuelve 6ª menor; las justas siguen justas.

          Las 3ª y 6ª son **consonancias imperfectas**; la 5ª y la 8ª, **perfectas**. Las 2ª, las
          7ª y el **tritono** son **disonancias**: en la música tonal piden resolver. Los
          acordes se construyen apilando terceras.
        `,
        md`
          An **interval** is the distance between two notes. It is named by two things:

          1. **Its number**: how many letter names it spans, counting both. C–E is a **3rd** (C,
             D, E); C–G a **5th**.
          2. **Its quality**: how many half steps it has. 2nds, 3rds, 6ths and 7ths are
             **major** or **minor**; 4ths, 5ths and octaves are **perfect**. A half step more
             than major or perfect makes it **augmented**; one less than minor or perfect,
             **diminished**.

          | Interval | Half steps | Example |
          | --- | --- | --- |
          | minor / major 2nd | 1 / 2 | E–F / C–D |
          | minor / major 3rd | 3 / 4 | A–C / C–E |
          | perfect 4th | 5 | C–F |
          | augmented 4th / diminished 5th (tritone) | 6 | F–B / B–F |
          | perfect 5th | 7 | C–G |
          | minor / major 6th | 8 / 9 | E–C / C–A |
          | minor / major 7th | 10 / 11 | G–F / C–B |
          | perfect octave | 12 | C–C |

          **Inverting** an interval (raising its lower note an octave) makes the numbers add up
          to 9 and turns the quality round: a major 3rd becomes a minor 6th; perfect ones stay
          perfect.

          3rds and 6ths are **imperfect consonances**; the 5th and the octave, **perfect** ones.
          2nds, 7ths and the **tritone** are **dissonances**: in tonal music they ask to resolve.
          Chords are built by stacking thirds.
        `,
      ),
      examples: [
        {
          notes:
            "C4:2 D4:2 | C4:2 E4:2 | C4:2 F4:2 | C4:2 G4:2 | C4:2 A4:2 | C4:2 B4:2 | C4:2 C5:2",
          caption: tx(
            "Los intervalos desde Do: los de la escala mayor.",
            "The intervals from C: those of the major scale.",
          ),
          labels: [
            tx("2ª M", "M2"),
            tx("3ª M", "M3"),
            tx("4ª J", "P4"),
            tx("5ª J", "P5"),
            tx("6ª M", "M6"),
            tx("7ª M", "M7"),
            tx("8ª J", "P8"),
          ],
        },
        {
          notes: "E4:2 G4:2 | A4:2 F5:2 | F4:2 B4:2 | B4:2 F5:2",
          caption: tx(
            "Una 3ª menor, una 6ª menor y el tritono, como 4ª aumentada y como 5ª disminuida.",
            "A minor 3rd, a minor 6th and the tritone, as an augmented 4th and a diminished 5th.",
          ),
          labels: [tx("3ª m", "m3"), tx("6ª m", "m6"), tx("4ª A", "A4"), tx("5ª d", "d5")],
        },
      ],
    },
    {
      id: "basics.meter",
      title: tx("Compás y pulso", "Metre and beat"),
      body: tx(
        md`
          El **compás** agrupa los pulsos. La fracción del principio de la partitura dice
          cuántos hay (arriba) y qué figura vale cada uno (abajo):

          - **Compases simples**, cuyo pulso se divide en dos: \`2/4\` (Rondo alla turca, Por
            una cabeza), \`3/4\` (el Aria de las Variaciones Goldberg), \`4/4\` (el Preludio en
            Do de Bach) y \`3/8\` (Para Elisa).
          - **Compases compuestos**, cuyo pulso es una negra con puntillo que se divide en tres:
            \`6/8\`, \`9/8\` (Claro de luna: tres pulsos) y \`12/8\` (el Nocturno op. 9 n.º 2:
            cuatro pulsos).

          El primer tiempo de cada compás es el **fuerte**: los cambios de acorde importantes y
          las cadencias suelen caer en él. Una **anacrusa** son las notas que empiezan antes
          del primer compás completo; la partitura decide si cuenta como compás 0 o 1, y el
          análisis sigue su numeración.

          En el análisis, «t. 2» es el segundo pulso tal como lo escribe la partitura: en 12/8,
          la segunda negra con puntillo; en 3/8, la segunda corchea.
        `,
        md`
          The **time signature** groups the beats. The fraction at the start of the score says
          how many there are (top) and which note value each is (bottom):

          - **Simple metres**, whose beat divides in two: \`2/4\` (Rondo alla turca, Por una
            cabeza), \`3/4\` (the Aria of the Goldberg Variations), \`4/4\` (Bach's Prelude in
            C) and \`3/8\` (Für Elise).
          - **Compound metres**, whose beat is a dotted quarter that divides in three: \`6/8\`,
            \`9/8\` (Clair de lune: three beats) and \`12/8\` (the Nocturne Op. 9 No. 2: four
            beats).

          The first beat of each bar is the **downbeat**: important chord changes and cadences
          tend to fall on it. A **pickup** (anacrusis) is the notes that start before the first
          full bar; the score decides whether it counts as bar 0 or 1, and the analysis follows
          its numbering.

          In the analysis, "beat 2" is the second beat as the score writes it: in 12/8, the
          second dotted quarter; in 3/8, the second eighth.
        `,
      ),
    },
  ],
  questions: [
    {
      topic: "basics.notes",
      prompt: tx(
        "¿Entre qué notas naturales hay un semitono?",
        "Between which natural notes is there a half step?",
      ),
      options: [
        tx("Mi–Fa y Si–Do", "E–F and B–C"),
        tx("Do–Re y Fa–Sol", "C–D and F–G"),
        tx("La–Si y Re–Mi", "A–B and D–E"),
        tx("Sol–La y Do–Re", "G–A and C–D"),
      ],
      explanation: tx(
        "En el teclado no hay tecla negra entre Mi y Fa ni entre Si y Do.",
        "On the keyboard there is no black key between E and F or between B and C.",
      ),
    },
    {
      topic: "basics.notes",
      prompt: tx(
        "¿Hasta dónde vale una alteración escrita en la partitura?",
        "How long does an accidental written in a score last?",
      ),
      options: [
        tx("Hasta el final del compás, en esa octava", "To the end of the bar, in that octave"),
        tx("Hasta el final de la pieza", "To the end of the piece"),
        tx("Solo para esa nota", "For that note only"),
        tx("Hasta la siguiente doble barra", "Until the next double bar line"),
      ],
      explanation: tx(
        "Las de la armadura valen siempre; las escritas junto a una nota, hasta la barra de compás.",
        "Those of the key signature last throughout; those written by a note, until the bar line.",
      ),
    },
    {
      topic: "basics.intervals",
      prompt: tx(
        "¿Cuántos semitonos tiene una 5ª justa?",
        "How many half steps are in a perfect 5th?",
      ),
      options: [tx("7", "7"), tx("5", "5"), tx("6", "6"), tx("8", "8")],
      explanation: tx(
        "Do–Sol: Do♯, Re, Re♯, Mi, Fa, Fa♯, Sol son siete semitonos.",
        "C–G: C♯, D, D♯, E, F, F♯, G are seven half steps.",
      ),
    },
    {
      topic: "basics.intervals",
      prompt: tx(
        "Si se invierte una 3ª mayor, ¿qué intervalo resulta?",
        "Inverting a major 3rd gives what interval?",
      ),
      options: [
        tx("6ª menor", "Minor 6th"),
        tx("6ª mayor", "Major 6th"),
        tx("5ª justa", "Perfect 5th"),
        tx("4ª aumentada", "Augmented 4th"),
      ],
      explanation: tx(
        "Los números suman 9 (3 + 6) y mayor se vuelve menor: Do–Mi invertido es Mi–Do, una 6ª menor.",
        "The numbers add up to 9 (3 + 6) and major turns minor: C–E inverted is E–C, a minor 6th.",
      ),
    },
    {
      topic: "basics.intervals",
      prompt: tx("¿Qué es un tritono?", "What is a tritone?"),
      options: [
        tx(
          "Un intervalo de tres tonos: la 4ª aumentada o la 5ª disminuida",
          "An interval of three whole steps: the augmented 4th or diminished 5th",
        ),
        tx("Un acorde de tres notas", "A three-note chord"),
        tx("Tres notas seguidas por grado", "Three notes in a row by step"),
        tx("Una 3ª mayor más un tono", "A major 3rd plus a whole step"),
      ],
      explanation: tx(
        "Seis semitonos, como Fa–Si. Es la disonancia del acorde de séptima de dominante (entre su 3ª y su 7ª).",
        "Six half steps, as F–B. It is the dissonance of the dominant seventh chord (between its 3rd and 7th).",
      ),
    },
    {
      topic: "basics.meter",
      prompt: tx(
        "¿Cuál de estos compases es compuesto?",
        "Which of these time signatures is compound?",
      ),
      options: [tx("12/8", "12/8"), tx("3/4", "3/4"), tx("2/4", "2/4"), tx("4/4", "4/4")],
      explanation: tx(
        "En 12/8 el pulso es una negra con puntillo que se divide en tres corcheas: cuatro pulsos por compás.",
        "In 12/8 the beat is a dotted quarter that divides into three eighths: four beats a bar.",
      ),
    },
    {
      topic: "basics.meter",
      prompt: tx("¿Qué es una anacrusa?", "What is a pickup (anacrusis)?"),
      options: [
        tx(
          "Las notas que empiezan antes del primer compás completo",
          "The notes that start before the first full bar",
        ),
        tx("El último compás de la pieza", "The last bar of the piece"),
        tx("Un cambio de compás", "A change of time signature"),
        tx(
          "Una nota que se adelanta al acorde siguiente",
          "A note that arrives before the next chord",
        ),
      ],
      explanation: tx(
        "Por eso algunas partituras empiezan a contar en el compás 0; la que se adelanta al acorde es la anticipación.",
        "That is why some scores start counting at bar 0; the note that arrives before its chord is an anticipation.",
      ),
    },
  ],
};
