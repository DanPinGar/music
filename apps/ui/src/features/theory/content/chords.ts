import { md, tx } from "../text";
import type { Section } from "../topics";

export const chords: Section = {
  id: "chords",
  title: tx("Acordes", "Chords"),
  summary: tx(
    "Tríadas y acordes de séptima, sus inversiones y cómo se escriben en cifrado americano.",
    "Triads and seventh chords, their inversions and how chord symbols write them.",
  ),
  topics: [
    {
      id: "chords.triads",
      title: tx("Tríadas", "Triads"),
      body: tx(
        md`
          Una **tríada** son tres notas apiladas por terceras: la **fundamental** (la que le da
          nombre), la **tercera** y la **quinta**. Según sus terceras hay cuatro especies:

          | Tríada | Terceras | Quinta | En Do | Cifrado |
          | --- | --- | --- | --- | --- |
          | Mayor | 3ª M + 3ª m | justa | Do Mi Sol | \`C\` |
          | Menor | 3ª m + 3ª M | justa | Do Mi♭ Sol | \`Cm\` |
          | Disminuida | 3ª m + 3ª m | disminuida | Do Mi♭ Sol♭ | \`Co\` |
          | Aumentada | 3ª M + 3ª M | aumentada | Do Mi Sol♯ | \`C+\` |

          La mayor y la menor son estables; la disminuida y la aumentada tienen una quinta
          disonante y piden moverse. En una tonalidad mayor, los acordes de I, IV y V son mayores,
          los de ii, iii y vi menores y el de vii disminuido.
        `,
        md`
          A **triad** is three notes stacked in thirds: the **root** (which names it), the
          **third** and the **fifth**. Their thirds give four qualities:

          | Triad | Thirds | Fifth | On C | Symbol |
          | --- | --- | --- | --- | --- |
          | Major | M3 + m3 | perfect | C E G | \`C\` |
          | Minor | m3 + M3 | perfect | C E♭ G | \`Cm\` |
          | Diminished | m3 + m3 | diminished | C E♭ G♭ | \`Co\` |
          | Augmented | M3 + M3 | augmented | C E G♯ | \`C+\` |

          Major and minor triads are stable; diminished and augmented ones have a dissonant fifth
          and ask to move. In a major key, the chords on I, IV and V are major, those on ii, iii
          and vi minor and the one on vii diminished.
        `,
      ),
      examples: [
        {
          notes:
            "C4:2 E4:2 G4:2 ^C | C4:2 Eb4:2 G4:2 ^Cm | C4:2 Eb4:2 Gb4:2 ^Co | C4:2 E4:2 G#4:2 ^C+",
          caption: tx(
            "Las cuatro tríadas sobre Do: mayor, menor, disminuida y aumentada.",
            "The four triads on C: major, minor, diminished and augmented.",
          ),
          labels: [
            tx("mayor", "major"),
            tx("menor", "minor"),
            tx("dism.", "dim."),
            tx("aum.", "aug."),
          ],
        },
      ],
    },
    {
      id: "chords.sevenths",
      title: tx("Acordes de séptima", "Seventh chords"),
      body: tx(
        md`
          Añadiendo otra tercera a una tríada sale un **acorde de séptima**: la nota nueva está
          una 7ª por encima de la fundamental. Los cinco que más aparecen:

          | Acorde | Tríada + 7ª | En la tonalidad | Ejemplo | Cifrado |
          | --- | --- | --- | --- | --- |
          | Séptima de dominante | mayor + 7ª m | V7 | Sol Si Re Fa | \`G7\` |
          | Séptima mayor | mayor + 7ª M | I7 y IV7 en mayor | Do Mi Sol Si | \`Cmaj7\` |
          | Séptima menor | menor + 7ª m | ii7, iii7, vi7 | Re Fa La Do | \`Dm7\` |
          | Semidisminuido | disminuida + 7ª m | viiø7 en mayor, iiø7 en menor | Si Re Fa La | \`Bø7\` |
          | Séptima disminuida | disminuida + 7ª d | vii°7 en menor | Si Re Fa La♭ | \`Bo7\` |

          El de **dominante** es el más importante de la música tonal: su 3ª (la sensible) y su
          7ª forman un tritono que se resuelve hacia dentro, en la tónica (Si→Do, Fa→Mi). El de
          **séptima disminuida** son tres terceras menores, una encima de otra: divide la octava
          en partes iguales, cualquiera de sus notas puede ser la sensible, y por eso sirve para
          [modular](#modulation.enharmonic). \`Cm(maj7)\` (menor con 7ª mayor) aparece pocas veces.
        `,
        md`
          Adding another third to a triad gives a **seventh chord**: the new note is a 7th
          above the root. The five that appear most:

          | Chord | Triad + 7th | In the key | Example | Symbol |
          | --- | --- | --- | --- | --- |
          | Dominant seventh | major + m7 | V7 | G B D F | \`G7\` |
          | Major seventh | major + M7 | I7 and IV7 in major | C E G B | \`Cmaj7\` |
          | Minor seventh | minor + m7 | ii7, iii7, vi7 | D F A C | \`Dm7\` |
          | Half-diminished | diminished + m7 | viiø7 in major, iiø7 in minor | B D F A | \`Bø7\` |
          | Diminished seventh | diminished + d7 | vii°7 in minor | B D F A♭ | \`Bo7\` |

          The **dominant** seventh is the most important chord of tonal music: its 3rd (the
          leading tone) and its 7th make a tritone that resolves inwards onto the tonic (B→C,
          F→E). The **diminished seventh** is three minor thirds stacked: it splits the octave
          evenly, any of its notes can be the leading tone, and that is why it serves to
          [modulate](#modulation.enharmonic). \`Cm(maj7)\` (minor with a major 7th) is rare.
        `,
      ),
      examples: [
        {
          notes:
            "G3:2 B3:2 D4:2 F4:2 ^G7 | C4:2 E4:2 G4:2 B4:2 ^Cmaj7 | D4:2 F4:2 A4:2 C5:2 ^Dm7 | B3:2 D4:2 F4:2 A4:2 ^Bø7 | B3:2 D4:2 F4:2 Ab4:2 ^Bo7",
          caption: tx(
            "Los cinco acordes de séptima, con sus notas en Do mayor y La menor.",
            "The five seventh chords, with their notes in C major and A minor.",
          ),
        },
      ],
    },
    {
      id: "chords.inversions",
      title: tx("Inversiones y bajo", "Inversions and the bass"),
      body: tx(
        md`
          La nota más grave de un acorde es su **bajo**. Si el bajo es la fundamental, el
          acorde está en **estado fundamental**; si no, está **invertido**:

          - **Primera inversión**: la 3ª en el bajo (Mi–Sol–Do).
          - **Segunda inversión**: la 5ª en el bajo (Sol–Do–Mi). Es inestable y aparece en usos
            concretos, como el [seis-cuatro cadencial](#chromatic.cadential64).
          - **Tercera inversión** (solo con séptima): la 7ª en el bajo (Fa–Sol–Si–Re).

          Invertir no cambia el acorde, cambia su color y, sobre todo, la línea del bajo: las
          inversiones permiten bajos que se mueven por grados. El cifrado escribe la nota del
          bajo tras una barra (\`C/E\`, \`G7/B\`) y los grados con [cifras](#numerals.figures)
          (\`I6\`, \`V65\`).
        `,
        md`
          A chord's lowest note is its **bass**. When the bass is the root, the chord is in
          **root position**; otherwise it is **inverted**:

          - **First inversion**: the 3rd in the bass (E–G–C).
          - **Second inversion**: the 5th in the bass (G–C–E). It is unstable and shows up in
            specific uses, as the [cadential six-four](#chromatic.cadential64).
          - **Third inversion** (sevenths only): the 7th in the bass (F–G–B–D).

          Inverting does not change the chord; it changes its colour and, above all, the bass
          line: inversions let the bass move by step. Chord symbols write the bass note after a
          slash (\`C/E\`, \`G7/B\`) and numerals use [figures](#numerals.figures) (\`I6\`,
          \`V65\`).
        `,
      ),
      examples: [
        {
          notes:
            "C3:2 G3:2 C4:2 E4:2 =I ^C | E3:2 G3:2 C4:2 G4:2 =I6 ^C/E | G3:2 C4:2 E4:2 G4:2 =I64 ^C/G",
          key: "C major",
          caption: tx(
            "Do mayor en estado fundamental, primera y segunda inversión.",
            "C major in root position, first and second inversion.",
          ),
        },
        {
          notes:
            "G2:2 B3:2 D4:2 F4:2 =V7 ^G7 | B2:2 D4:2 F4:2 G4:2 =V65 ^G7/B | D3:2 F3:2 G3:2 B3:2 =V43 ^G7/D | F2:2 G3:2 B3:2 D4:2 =V42 ^G7/F",
          key: "C major",
          caption: tx(
            "Sol7 en estado fundamental y en sus tres inversiones.",
            "G7 in root position and its three inversions.",
          ),
        },
      ],
    },
    {
      id: "chords.symbols",
      title: tx("Cifrado americano", "Chord symbols"),
      body: tx(
        md`
          El **cifrado americano** nombra el acorde por su fundamental, en letras, seguida de su
          especie. Todas las que salen en los análisis, sobre Do:

          | Cifrado | Notas | Qué es |
          | --- | --- | --- |
          | \`C\` · \`Cm\` | Do Mi Sol · Do Mi♭ Sol | Tríada mayor · menor |
          | \`Co\` · \`C+\` | Do Mi♭ Sol♭ · Do Mi Sol♯ | Disminuida · aumentada |
          | \`C5\` | Do Sol | Quinta sola, sin tercera |
          | \`Csus4\` | Do Fa Sol | La 4ª en lugar de la 3ª («suspendida») |
          | \`C6\` · \`Cm6\` | Do Mi Sol La · Do Mi♭ Sol La | Tríada con 6ª mayor añadida |
          | \`C7\` | Do Mi Sol Si♭ | Séptima de dominante |
          | \`Cmaj7\` | Do Mi Sol Si | Séptima mayor |
          | \`Cm7\` | Do Mi♭ Sol Si♭ | Séptima menor |
          | \`Cm(maj7)\` | Do Mi♭ Sol Si | Menor con 7ª mayor |
          | \`Cø7\` = \`Cm7b5\` | Do Mi♭ Sol♭ Si♭ | Semidisminuido |
          | \`Co7\` = \`Cdim7\` | Do Mi♭ Sol♭ Si𝄫 | Séptima disminuida |
          | \`C7b5\` · \`C7#5\` | Do Mi Sol♭ Si♭ · Do Mi Sol♯ Si♭ | Dominante con la 5ª alterada |
          | \`C9\` · \`C7b9\` · \`C7#9\` | + Re · + Re♭ · + Re♯ | Dominante con novena |
          | \`C7sus4\` | Do Fa Sol Si♭ | Dominante con la 4ª en lugar de la 3ª |

          Una barra da el bajo: \`C/E\` es Do mayor con Mi en el bajo. Las novenas y las quintas
          alteradas son colores del jazz y del tango (Passwonky, Por una cabeza); en la música
          clásica el acorde suele quedarse en la séptima.
        `,
        md`
          A **chord symbol** names the chord by its root, in letters, followed by its quality.
          All those in the analyses, on C:

          | Symbol | Notes | What it is |
          | --- | --- | --- |
          | \`C\` · \`Cm\` | C E G · C E♭ G | Major · minor triad |
          | \`Co\` · \`C+\` | C E♭ G♭ · C E G♯ | Diminished · augmented |
          | \`C5\` | C G | A bare fifth, no third |
          | \`Csus4\` | C F G | The 4th instead of the 3rd ("suspended") |
          | \`C6\` · \`Cm6\` | C E G A · C E♭ G A | Triad with an added major 6th |
          | \`C7\` | C E G B♭ | Dominant seventh |
          | \`Cmaj7\` | C E G B | Major seventh |
          | \`Cm7\` | C E♭ G B♭ | Minor seventh |
          | \`Cm(maj7)\` | C E♭ G B | Minor with a major 7th |
          | \`Cø7\` = \`Cm7b5\` | C E♭ G♭ B♭ | Half-diminished |
          | \`Co7\` = \`Cdim7\` | C E♭ G♭ B𝄫 | Diminished seventh |
          | \`C7b5\` · \`C7#5\` | C E G♭ B♭ · C E G♯ B♭ | Dominant with an altered 5th |
          | \`C9\` · \`C7b9\` · \`C7#9\` | + D · + D♭ · + D♯ | Dominant with a ninth |
          | \`C7sus4\` | C F G B♭ | Dominant with the 4th instead of the 3rd |

          A slash gives the bass: \`C/E\` is C major with E in the bass. Ninths and altered fifths
          are colours of jazz and tango (Passwonky, Por una cabeza); in classical music chords
          tend to stop at the seventh.
        `,
      ),
      examples: [
        {
          notes: "G3:2 C4:2 D4:2 F4:2 ^G7sus4, G3:2 B3:2 D4:2 F4:2 ^G7 | C3:4 C4:4 E4:4 G4:4 ^C",
          caption: tx(
            "Una cuarta suspendida que baja a la tercera: `G7sus4` y `G7`.",
            "A suspended fourth falling to the third: `G7sus4` then `G7`.",
          ),
        },
      ],
    },
  ],
  questions: [
    {
      topic: "chords.triads",
      prompt: tx(
        "¿Qué terceras forman una tríada disminuida?",
        "Which thirds make a diminished triad?",
      ),
      options: [
        tx("Dos terceras menores", "Two minor thirds"),
        tx("Una mayor y una menor", "A major and a minor third"),
        tx("Una menor y una mayor", "A minor and a major third"),
        tx("Dos terceras mayores", "Two major thirds"),
      ],
      explanation: tx(
        "Si–Re–Fa: dos 3ª menores, que dan una 5ª disminuida. Dos mayores dan la aumentada.",
        "B–D–F: two minor 3rds, which make a diminished 5th. Two major ones make the augmented triad.",
      ),
    },
    {
      topic: "chords.sevenths",
      prompt: tx(
        "¿Qué acorde de séptima se forma sobre el quinto grado de una tonalidad mayor?",
        "Which seventh chord is built on the fifth degree of a major key?",
      ),
      options: [
        tx(
          "Séptima de dominante: tríada mayor y 7ª menor",
          "Dominant seventh: major triad and minor 7th",
        ),
        tx("Séptima mayor", "Major seventh"),
        tx("Séptima menor", "Minor seventh"),
        tx("Semidisminuido", "Half-diminished"),
      ],
      explanation: tx("En Do mayor, Sol Si Re Fa: `G7`.", "In C major, G B D F: `G7`."),
    },
    {
      topic: "chords.sevenths",
      prompt: tx("¿Qué notas tiene `Bø7`?", "Which notes make `Bø7`?"),
      options: [
        tx("Si Re Fa La", "B D F A"),
        tx("Si Re Fa La♭", "B D F A♭"),
        tx("Si Re♯ Fa♯ La", "B D♯ F♯ A"),
        tx("Si Re Fa♯ La", "B D F♯ A"),
      ],
      explanation: tx(
        "Semidisminuido: tríada disminuida (Si Re Fa) y 7ª menor (La). Con La♭ sería el de séptima disminuida.",
        "Half-diminished: a diminished triad (B D F) and a minor 7th (A). With A♭ it would be the diminished seventh.",
      ),
    },
    {
      topic: "chords.inversions",
      prompt: tx(
        "Un acorde con la quinta en el bajo está…",
        "A chord with its fifth in the bass is in…",
      ),
      options: [
        tx("En segunda inversión", "Second inversion"),
        tx("En primera inversión", "First inversion"),
        tx("En estado fundamental", "Root position"),
        tx("En tercera inversión", "Third inversion"),
      ],
      explanation: tx(
        "Fundamental en el bajo: estado fundamental; 3ª: primera inversión; 5ª: segunda; 7ª: tercera.",
        "Root in the bass: root position; 3rd: first inversion; 5th: second; 7th: third.",
      ),
    },
    {
      topic: "chords.symbols",
      prompt: tx("En `G7/B`, ¿qué nota está en el bajo?", "In `G7/B`, which note is in the bass?"),
      options: [tx("Si", "B"), tx("Sol", "G"), tx("Re", "D"), tx("Fa", "F")],
      explanation: tx(
        "Lo que va tras la barra es el bajo: Sol7 en primera inversión, `V65` en Do mayor.",
        "What follows the slash is the bass: G7 in first inversion, `V65` in C major.",
      ),
    },
    {
      topic: "chords.symbols",
      prompt: tx(
        "¿Qué significa «sus4» en un cifrado?",
        'What does "sus4" mean in a chord symbol?',
      ),
      options: [
        tx("Que la 4ª ocupa el lugar de la 3ª", "That the 4th takes the place of the 3rd"),
        tx("Que se añade una 4ª al acorde", "That a 4th is added to the chord"),
        tx("Que la 4ª está aumentada", "That the 4th is augmented"),
        tx("Que el acorde está en cuarta inversión", "That the chord is in fourth inversion"),
      ],
      explanation: tx(
        "`Csus4` es Do Fa Sol, sin Mi: la 4ª está «suspendida» y suele bajar a la 3ª.",
        '`Csus4` is C F G, without E: the 4th is "suspended" and usually falls to the 3rd.',
      ),
    },
  ],
};
