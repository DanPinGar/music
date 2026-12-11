import { md, tx } from "../text";
import type { Section } from "../topics";

export const modulation: Section = {
  id: "modulation",
  title: tx("Modulación", "Modulation"),
  summary: tx(
    "Cómo cambia de tonalidad la música: por acorde pivote, directa, cromática, enarmónica o por progresión.",
    "How music changes key: by a pivot chord, directly, chromatically, enharmonically or by sequence.",
  ),
  topics: [
    {
      id: "modulation.tonicization",
      title: tx("Tonicización y modulación", "Tonicization and modulation"),
      body: tx(
        md`
          **Modular** es cambiar de tonalidad: la música se instala en otra tónica. Se reconoce
          porque:

          - aparecen de forma estable las alteraciones de la tonalidad nueva (un Fa♯ que se
            mantiene, al ir de Do a Sol);
          - hay una **cadencia** en la tonalidad nueva que la confirma.

          Si solo se destaca un acorde por un momento, con su dominante secundaria, y la música
          vuelve enseguida, es una **tonicización** (ver
          [Dominantes secundarias](#chromatic.secondary)). La frontera no siempre es clara: el
          análisis habla de modulación cuando la tonalidad nueva dura una frase y cadencia.

          Las modulaciones más comunes van a las [tonalidades vecinas](#scales.relative): a la
          dominante desde una tonalidad mayor (Do → Sol) y a la relativa mayor desde una menor
          (La menor → Do mayor). En el análisis, la casilla del compás muestra «→ Sol mayor» y
          la observación dice cómo se llega: por acorde pivote, directa, cromática, enarmónica o
          por progresión.
        `,
        md`
          To **modulate** is to change key: the music settles on another tonic. It shows
          because:

          - the new key's accidentals appear and stay (an F♯ that holds, going from C to G);
          - a **cadence** in the new key confirms it.

          If a chord is only stressed for a moment, with its secondary dominant, and the music
          soon returns, it is a **tonicization** (see [Secondary dominants](#chromatic.secondary)).
          The line is not always sharp: the analysis speaks of modulation when the new key lasts
          a phrase and has a cadence.

          The commonest modulations go to [closely related keys](#scales.relative): to the
          dominant from a major key (C → G) and to the relative major from a minor one (A minor
          → C major). In the analysis, the bar's cell shows "→ G major" and the remark says how
          it gets there: by a pivot chord, direct, chromatic, enharmonic or sequential.
        `,
      ),
    },
    {
      id: "modulation.pivot",
      title: tx("Por acorde pivote", "By a pivot chord"),
      body: tx(
        md`
          La modulación más suave usa un **acorde pivote**: un acorde que pertenece a las dos
          tonalidades y se oye primero en la vieja y después en la nueva. Se analiza con dos
          grados: de Do mayor a Sol mayor, \`Am\` es \`vi\` en Do y \`ii\` en Sol, y prepara la
          dominante de Sol (\`D7\`). El análisis lo escribe así: «vi = ii».

          Las tonalidades vecinas comparten varios acordes, así que siempre hay pivotes
          posibles; cuanto más lejanas, menos acordes comunes.
        `,
        md`
          The smoothest modulation uses a **pivot chord**: a chord that belongs to both keys and
          is heard first in the old one and then in the new. It is analysed with two numerals:
          from C major to G major, \`Am\` is \`vi\` in C and \`ii\` in G, and prepares G's
          dominant (\`D7\`). The analysis writes it "vi = ii".

          Closely related keys share several chords, so there are always possible pivots; the
          further apart the keys, the fewer the common chords.
        `,
      ),
      examples: [
        {
          notes: "C3 G4 C5 E5 ^C, A2 A4 C5 E5 ^Am, D3 A4 C5 F#5 ^D7, G2:2 G4:2 B4:2 G5:2 ^G",
          caption: tx(
            "De Do mayor a Sol mayor: La menor es vi en Do y ii en Sol.",
            "From C major to G major: A minor is vi in C and ii in G.",
          ),
          labels: [
            tx("I (Do)", "I (C)"),
            "vi = ii",
            tx("V7 (Sol)", "V7 (G)"),
            tx("I (Sol)", "I (G)"),
          ],
        },
      ],
      find: { modulation: ["pivot"] },
    },
    {
      id: "modulation.direct",
      title: tx("Directa", "Direct"),
      body: tx(
        md`
          En una modulación **directa** (o de frase) no hay acorde común: una frase acaba en una
          tonalidad y la siguiente empieza sin más en otra. Es habitual entre secciones (al pasar
          de A a B), y en la música popular, que a veces sube la última estrofa un tono entero.
        `,
        md`
          In a **direct** (or phrase) modulation there is no common chord: one phrase ends in a
          key and the next simply starts in another. It is common between sections (going from A
          to B), and in popular music, which sometimes lifts the last verse a whole step.
        `,
      ),
      find: { modulation: ["direct"] },
    },
    {
      id: "modulation.chromatic",
      title: tx("Cromática", "Chromatic"),
      body: tx(
        md`
          En una modulación **cromática** una voz se mueve por semitono cromático (Do → Do♯) y
          esa nota alterada lleva a la tonalidad nueva, normalmente como su sensible. El cambio se
          oye en esa voz más que en un acorde común.
        `,
        md`
          In a **chromatic** modulation a voice moves by chromatic half step (C → C♯) and that
          altered note leads into the new key, usually as its leading tone. The change is heard in
          that voice rather than in a shared chord.
        `,
      ),
      examples: [
        {
          notes: "C3 G4 C5 E5 ^C, C#3 G4 A4 E5 ^A7/C#, D3:2 F4:2 A4:2 D5:2 ^Dm",
          caption: tx(
            "De Do mayor a Re menor: Do sube a Do♯, la sensible de Re.",
            "From C major to D minor: C rises to C♯, the leading tone of D.",
          ),
          labels: [tx("I (Do)", "I (C)"), tx("V⁶₅ (re)", "V⁶₅ (d)"), tx("i (re)", "i (d)")],
        },
      ],
      find: { modulation: ["chromatic"] },
    },
    {
      id: "modulation.enharmonic",
      title: tx("Enarmónica", "Enharmonic"),
      body: tx(
        md`
          Una modulación **enarmónica** reinterpreta un acorde **cambiando el nombre de alguna
          de sus notas**: se oye igual, pero se resuelve como otro acorde, en otra tonalidad. Los
          dos acordes que más se usan:

          - La **séptima disminuida**: son terceras menores iguales, así que cualquiera de sus
            cuatro notas puede escribirse como sensible. Si Re Fa La♭ (\`viio7\` de Do) es también
            Sol♯ Si Re Fa (\`viio7\` de La), Re Fa La♭ Do♭ y Mi♯ Sol♯ Si Re.
          - La **sexta aumentada alemana** suena como un séptima de dominante: Fa La Do Re♯
            (\`Ger65\` de La menor) suena igual que Fa La Do Mi♭ (\`V7\` de Si♭).

          Permite saltar a tonalidades lejanas en un solo acorde.
        `,
        md`
          An **enharmonic** modulation reinterprets a chord by **respelling some of its notes**:
          it sounds the same, but resolves as another chord, in another key. The two chords most
          used:

          - The **diminished seventh**: equal minor thirds, so any of its four notes can be
            written as a leading tone. B D F A♭ (\`viio7\` of C) is also G♯ B D F (\`viio7\` of
            A), D F A♭ C♭ and E♯ G♯ B D.
          - The **German augmented sixth** sounds like a dominant seventh: F A C D♯ (\`Ger65\` of
            A minor) sounds the same as F A C E♭ (\`V7\` of B♭).

          It allows leaps to distant keys in a single chord.
        `,
      ),
      examples: [
        {
          notes: "C3 G4 C5 E5 ^C, B2 F4 Ab4 D5 ^Bo7, B2 F4 G#4 D5 ^G#o7/B, A2:2 E4:2 A4:2 C5:2 ^Am",
          caption: tx(
            "La♭ se reescribe como Sol♯: el mismo sonido, ahora sensible de La.",
            "A♭ is respelled as G♯: the same sound, now the leading tone of A.",
          ),
          labels: [
            tx("I (Do)", "I (C)"),
            tx("vii°7 (Do)", "vii°7 (C)"),
            tx("vii°⁶₅ (la)", "vii°⁶₅ (a)"),
            tx("i (la)", "i (a)"),
          ],
        },
      ],
      find: { modulation: ["enharmonic"] },
    },
    {
      id: "modulation.sequential",
      title: tx("Por progresión", "Sequential"),
      body: tx(
        md`
          Una **progresión** (o secuencia) repite un fragmento transportado, un grado más arriba
          o más abajo cada vez. Si la repetición cambia también la tonalidad, la música modula
          **por progresión**: la serie de dominantes secundarias del círculo de quintas (\`V/ii\`,
          \`V/V\`, \`V\`…) es el caso típico, y deja la tonalidad nueva al final de la cadena.
        `,
        md`
          A **sequence** repeats a fragment transposed, a step higher or lower each time. If the
          repetition also changes key, the music modulates **by sequence**: the chain of secondary
          dominants around the circle of fifths (\`V/ii\`, \`V/V\`, \`V\`…) is the typical case,
          and leaves the new key at the end of the chain.
        `,
      ),
      find: { modulation: ["sequential"] },
    },
  ],
  questions: [
    {
      topic: "modulation.tonicization",
      prompt: tx(
        "¿Qué diferencia una modulación de una tonicización?",
        "What sets a modulation apart from a tonicization?",
      ),
      options: [
        tx(
          "Que la tonalidad nueva se asienta y se confirma con una cadencia",
          "The new key settles and is confirmed by a cadence",
        ),
        tx(
          "Que la modulación usa siempre un acorde pivote",
          "A modulation always uses a pivot chord",
        ),
        tx("Que la tonicización cambia la armadura", "A tonicization changes the key signature"),
        tx("Ninguna: son lo mismo", "Nothing: they are the same"),
      ],
      explanation: tx(
        "Una tonicización destaca un grado un momento (con su dominante secundaria) y vuelve; una modulación se queda.",
        "A tonicization stresses a degree for a moment (with its secondary dominant) and returns; a modulation stays.",
      ),
    },
    {
      topic: "modulation.pivot",
      prompt: tx(
        "En una modulación por acorde pivote, el pivote…",
        "In a pivot-chord modulation, the pivot…",
      ),
      options: [
        tx(
          "Pertenece a las dos tonalidades y se lee con un grado en cada una",
          "Belongs to both keys and is read with a numeral in each",
        ),
        tx("Es siempre la dominante de la tonalidad nueva", "Is always the new key's dominant"),
        tx("Es un acorde cromático que no está en ninguna", "Is a chromatic chord in neither key"),
        tx("Es la tónica de la tonalidad vieja", "Is the old key's tonic"),
      ],
      explanation: tx(
        "De Do a Sol, `Am` es vi en Do y ii en Sol: «vi = ii».",
        'From C to G, `Am` is vi in C and ii in G: "vi = ii".',
      ),
    },
    {
      topic: "modulation.direct",
      prompt: tx("¿Qué es una modulación directa?", "What is a direct modulation?"),
      options: [
        tx(
          "Un cambio de tonalidad sin acorde común, a menudo al empezar una frase",
          "A change of key with no shared chord, often as a phrase starts",
        ),
        tx("Una modulación a la dominante", "A modulation to the dominant"),
        tx("Una modulación por semitono cromático", "A modulation by chromatic half step"),
        tx("Una vuelta a la tonalidad principal", "A return to the home key"),
      ],
      explanation: tx(
        "Una frase acaba en una tonalidad y la siguiente empieza en otra.",
        "One phrase ends in a key and the next starts in another.",
      ),
    },
    {
      topic: "modulation.enharmonic",
      prompt: tx(
        "¿Por qué la séptima disminuida sirve para modular enarmónicamente?",
        "Why does the diminished seventh serve for enharmonic modulation?",
      ),
      options: [
        tx(
          "Porque cualquiera de sus notas puede reescribirse como sensible",
          "Because any of its notes can be respelled as a leading tone",
        ),
        tx(
          "Porque es el acorde de tónica de cuatro tonalidades",
          "Because it is the tonic chord of four keys",
        ),
        tx("Porque no tiene tritono", "Because it has no tritone"),
        tx(
          "Porque siempre resuelve en la relativa",
          "Because it always resolves to the relative key",
        ),
      ],
      explanation: tx(
        "Son terceras menores iguales: Si Re Fa La♭ suena igual que Sol♯ Si Re Fa, que lleva a La.",
        "Equal minor thirds: B D F A♭ sounds the same as G♯ B D F, which leads to A.",
      ),
    },
  ],
};
