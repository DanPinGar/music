import { md, tx } from "../text";
import type { Section } from "../topics";

export const numerals: Section = {
  id: "numerals",
  title: tx("Grados y funciones", "Numerals and functions"),
  summary: tx(
    "Los números romanos del análisis: qué acorde nombran en cada tonalidad, sus cifras y su función.",
    "The analysis's Roman numerals: which chord they name in each key, their figures and their function.",
  ),
  topics: [
    {
      id: "numerals.roman",
      title: tx("Números romanos", "Roman numerals"),
      body: tx(
        md`
          El cifrado americano dice qué acorde suena; el **número romano** dice qué papel tiene
          en la tonalidad: sobre qué grado está. \`Am\` es \`vi\` en Do mayor, \`ii\` en Sol
          mayor e \`i\` en La menor. El mismo acorde cambia de grado al cambiar de tonalidad, y por
          eso el análisis da el grado en la tonalidad del momento.

          - **Mayúscula**: acorde mayor (\`I\`, \`IV\`, \`V\`). **Minúscula**: menor (\`ii\`,
            \`vi\`).
          - **°**: disminuido (\`viio\`); **ø**: semidisminuido (\`viiø7\`); **+**: aumentado
            (\`V+\`).
          - Un **7** añade la séptima, la que da la tonalidad: \`V7\` es de dominante, \`I7\` y
            \`IV7\` de séptima mayor, \`ii7\` de séptima menor.

          Los acordes de Do mayor, y sus séptimas:

          | Grado | I | ii | iii | IV | V | vi | vii° |
          | --- | --- | --- | --- | --- | --- | --- | --- |
          | Tríada | \`C\` | \`Dm\` | \`Em\` | \`F\` | \`G\` | \`Am\` | \`Bo\` |
          | Séptima | \`Cmaj7\` | \`Dm7\` | \`Em7\` | \`Fmaj7\` | \`G7\` | \`Am7\` | \`Bø7\` |
        `,
        md`
          A chord symbol says which chord sounds; a **Roman numeral** says what part it plays in
          the key: which degree it stands on. \`Am\` is \`vi\` in C major, \`ii\` in G major and
          \`i\` in A minor. The same chord changes numeral when the key changes, which is why the
          analysis gives the numeral in the key of the moment.

          - **Upper case**: a major chord (\`I\`, \`IV\`, \`V\`). **Lower case**: minor (\`ii\`,
            \`vi\`).
          - **°**: diminished (\`viio\`); **ø**: half-diminished (\`viiø7\`); **+**: augmented
            (\`V+\`).
          - A **7** adds the seventh the key gives: \`V7\` is a dominant seventh, \`I7\` and
            \`IV7\` major sevenths, \`ii7\` a minor seventh.

          The chords of C major, and their sevenths:

          | Degree | I | ii | iii | IV | V | vi | vii° |
          | --- | --- | --- | --- | --- | --- | --- | --- |
          | Triad | \`C\` | \`Dm\` | \`Em\` | \`F\` | \`G\` | \`Am\` | \`Bo\` |
          | Seventh | \`Cmaj7\` | \`Dm7\` | \`Em7\` | \`Fmaj7\` | \`G7\` | \`Am7\` | \`Bø7\` |
        `,
      ),
      examples: [
        {
          notes:
            "C4 E4 G4 =I ^C, D4 F4 A4 =ii ^Dm, E4 G4 B4 =iii ^Em, F4 A4 C5 =IV ^F, G4 B4 D5 =V ^G, A4 C5 E5 =vi ^Am, B4 D5 F5 =viio ^Bo, C5:2 E5:2 G5:2 =I ^C",
          key: "C major",
          caption: tx("Las tríadas de Do mayor.", "The triads of C major."),
        },
      ],
    },
    {
      id: "numerals.minor",
      title: tx("Los acordes en menor", "Chords in minor"),
      body: tx(
        md`
          En una tonalidad menor los acordes salen de la escala menor, con la séptima elevada
          cuando hace falta una sensible:

          | Grado | i | ii° | III | iv | V | VI | vii° |
          | --- | --- | --- | --- | --- | --- | --- | --- |
          | La menor | \`Am\` | \`Bo\` | \`C\` | \`Dm\` | \`E\` | \`F\` | \`G#o\` |

          - **V** y **vii°** llevan la sensible elevada (Sol♯ en La menor): por eso el V de una
            tonalidad menor es **mayor**, y su séptima \`V7\` es de dominante, como en mayor.
          - **vii°7** es de **séptima disminuida** (Sol♯ Si Re Fa) y **iiø7** semidisminuido (Si
            Re Fa La).
          - Sin la séptima elevada salen **v** (menor, sin fuerza de dominante) y **VII** (mayor,
            sobre la subtónica: Sol Si Re), que suele ir al III como su dominante.
          - Una pieza en menor puede acabar en un **I** mayor: la [tercera de
            picardía](#chromatic.mixture).
        `,
        md`
          In a minor key chords come from the minor scale, with the seventh raised whenever a
          leading tone is needed:

          | Degree | i | ii° | III | iv | V | VI | vii° |
          | --- | --- | --- | --- | --- | --- | --- | --- |
          | A minor | \`Am\` | \`Bo\` | \`C\` | \`Dm\` | \`E\` | \`F\` | \`G#o\` |

          - **V** and **vii°** carry the raised leading tone (G♯ in A minor): that is why a
            minor key's V is **major**, and its \`V7\` is a dominant seventh, as in major.
          - **vii°7** is a **diminished seventh** (G♯ B D F) and **iiø7** half-diminished (B D F
            A).
          - Without the raised seventh come **v** (minor, without a dominant's pull) and **VII**
            (major, on the subtonic: G B D), which tends to lead to III as its dominant.
          - A piece in minor may end on a major **I**: the [Picardy third](#chromatic.mixture).
        `,
      ),
      examples: [
        {
          notes:
            "A3 C4 E4 =i ^Am, B3 D4 F4 =iio ^Bo, C4 E4 G4 =III ^C, D4 F4 A4 =iv ^Dm, E4 G#4 B4 =V ^E, F4 A4 C5 =VI ^F, G#4 B4 D5 =viio ^G#o, A4:2 C5:2 E5:2 =i ^Am",
          key: "A minor",
          staves: "treble",
          caption: tx(
            "Las tríadas de La menor, con la sensible (Sol♯) en V y vii°.",
            "The triads of A minor, with the leading tone (G♯) in V and vii°.",
          ),
        },
      ],
    },
    {
      id: "numerals.figures",
      title: tx("Cifras de inversión", "Inversion figures"),
      body: tx(
        md`
          Los números junto al grado dicen la **inversión**. Vienen del bajo cifrado del Barroco:
          son los intervalos que suenan sobre el bajo, y se leen de arriba abajo («seis-cinco»).
          La app los escribe apilados (\`V65\`).

          | Acorde | Estado fundamental | 1ª inversión | 2ª inversión | 3ª inversión |
          | --- | --- | --- | --- | --- |
          | Tríada | (nada) \`I\` | 6 \`I6\` | 6/4 \`I64\` | — |
          | Séptima | 7 \`V7\` | 6/5 \`V65\` | 4/3 \`V43\` | 4/2 \`V42\` |

          Para saber qué nota está en el bajo: 6 y 6/5, la 3ª del acorde; 6/4 y 4/3, la 5ª; 4/2, la
          7ª. En Do mayor, \`V65\` es Sol7 con Si en el bajo (\`G7/B\`) y \`V42\` con Fa
          (\`G7/F\`), que tiene que bajar a Mi: \`V42\` va casi siempre a \`I6\`.
        `,
        md`
          The numbers beside the numeral give the **inversion**. They come from Baroque figured
          bass: they are the intervals sounding above the bass, read from top to bottom
          ("six-five"). The app stacks them (\`V65\`).

          | Chord | Root position | 1st inversion | 2nd inversion | 3rd inversion |
          | --- | --- | --- | --- | --- |
          | Triad | (none) \`I\` | 6 \`I6\` | 6/4 \`I64\` | — |
          | Seventh | 7 \`V7\` | 6/5 \`V65\` | 4/3 \`V43\` | 4/2 \`V42\` |

          To find the bass note: 6 and 6/5, the chord's 3rd; 6/4 and 4/3, its 5th; 4/2, its 7th.
          In C major, \`V65\` is G7 with B in the bass (\`G7/B\`) and \`V42\` has F (\`G7/F\`),
          which has to fall to E: \`V42\` nearly always goes to \`I6\`.
        `,
      ),
      examples: [
        {
          notes: "F3 A4 C5 D5 =ii65 ^Dm7/F, G3 G4 B4 D5 =V ^G, C3:2 G4:2 C5:2 E5:2 =I ^C",
          key: "C major",
          caption: tx(
            "`ii65`: Re menor con séptima y Fa en el bajo, antes de la dominante.",
            "`ii65`: D minor seventh with F in the bass, before the dominant.",
          ),
        },
        {
          notes: "C3 G3 E4 C5 =I ^C, C3 A3 F4 C5 =IV64 ^F/C, C3:2 G3:2 E4:2 C5:2 =I ^C",
          key: "C major",
          caption: tx(
            "`IV64` sobre el bajo de tónica: un seis-cuatro de bordadura.",
            "`IV64` over the tonic bass: a neighbouring six-four.",
          ),
        },
      ],
    },
    {
      id: "numerals.functions",
      title: tx("Funciones tonales", "Harmonic functions"),
      body: tx(
        md`
          Los acordes de una tonalidad se agrupan en tres **funciones**, según lo que hacen:

          - **Tónica** (T, azul en el análisis): reposo. \`I\`, y en su lugar \`vi\` (y a veces
            \`iii\`).
          - **Subdominante** o predominante (S, verde): se aleja de la tónica y prepara la
            dominante. \`IV\`, \`ii\`, y los cromáticos que hacen lo mismo: la
            [napolitana](#chromatic.neapolitan) y las [sextas aumentadas](#chromatic.augmented).
          - **Dominante** (D, rojo): tensión que pide la tónica. \`V\`, \`V7\`, \`viio\` y el
            [seis-cuatro cadencial](#chromatic.cadential64); las
            [dominantes secundarias](#chromatic.secondary) son dominantes de otro grado.

          La frase tonal típica va **T → S → D → T**: sale del reposo, se prepara, se tensa y
          vuelve. Al revés (D → S) es raro. En el análisis el color del grado dice su función
          en ese momento, que puede no ser la habitual: un \`vi\` tras \`V\` (cadencia rota)
          sustituye a la tónica.
        `,
        md`
          A key's chords fall into three **functions**, by what they do:

          - **Tonic** (T, blue in the analysis): rest. \`I\`, and in its place \`vi\` (and at
            times \`iii\`).
          - **Subdominant** or predominant (S, green): moves away from the tonic and prepares the
            dominant. \`IV\`, \`ii\`, and the chromatic chords that do the same: the
            [Neapolitan](#chromatic.neapolitan) and the [augmented sixths](#chromatic.augmented).
          - **Dominant** (D, red): tension that asks for the tonic. \`V\`, \`V7\`, \`viio\` and
            the [cadential six-four](#chromatic.cadential64); [secondary
            dominants](#chromatic.secondary) are dominants of another degree.

          The typical tonal phrase goes **T → S → D → T**: it leaves rest, gets ready, tenses and
          returns. The other way round (D → S) is rare. In the analysis the numeral's colour
          gives its function at that moment, which may not be the usual one: a \`vi\` after \`V\`
          (a deceptive cadence) stands in for the tonic.
        `,
      ),
      examples: [
        {
          notes:
            "C3 E4 G4 C5 =I ^C, F3 F4 A4 C5 =IV ^F, G3 F4 G4 B4 =V7 ^G7, C3:2 E4:2 G4:2 C5:2 =I ^C",
          key: "C major",
          caption: tx(
            "Tónica, subdominante, dominante, tónica.",
            "Tonic, subdominant, dominant, tonic.",
          ),
          labels: ["T", "S", "D", "T"],
        },
      ],
    },
  ],
  questions: [
    {
      topic: "numerals.roman",
      prompt: tx(
        "¿Qué indica que un número romano esté en minúscula?",
        "What does a lower-case Roman numeral mean?",
      ),
      options: [
        tx(
          "Que el acorde es menor (o disminuido, con °)",
          "That the chord is minor (or diminished, with °)",
        ),
        tx("Que la tonalidad está en modo menor", "That the key is minor"),
        tx("Que el acorde está invertido", "That the chord is inverted"),
        tx("Que el acorde no pertenece a la tonalidad", "That the chord is not in the key"),
      ],
      explanation: tx(
        "Mayúscula, acorde mayor; minúscula, menor; ° disminuido; ø semidisminuido; + aumentado.",
        "Upper case, a major chord; lower case, minor; ° diminished; ø half-diminished; + augmented.",
      ),
    },
    {
      topic: "numerals.minor",
      prompt: tx(
        "¿Por qué el V de una tonalidad menor es un acorde mayor?",
        "Why is a minor key's V a major chord?",
      ),
      options: [
        tx(
          "Porque se eleva la séptima de la escala para tener sensible",
          "Because the scale's seventh is raised to give a leading tone",
        ),
        tx("Porque se toma de la relativa mayor", "Because it comes from the relative major"),
        tx("Porque la armadura lo pide", "Because the key signature calls for it"),
        tx("Porque es una dominante secundaria", "Because it is a secondary dominant"),
      ],
      explanation: tx(
        "En La menor, Mi Sol♯ Si: el Sol♯ (la sensible) sube a La. Con Sol natural sería `v`, sin fuerza de dominante.",
        "In A minor, E G♯ B: the G♯ (leading tone) rises to A. With G natural it would be `v`, without a dominant's pull.",
      ),
    },
    {
      topic: "numerals.figures",
      prompt: tx(
        "¿Qué cifra lleva un acorde de séptima con la 7ª en el bajo?",
        "What figure does a seventh chord with its 7th in the bass take?",
      ),
      options: [tx("4/2", "4/2"), tx("6/5", "6/5"), tx("4/3", "4/3"), tx("6/4", "6/4")],
      explanation: tx(
        "Tercera inversión: sobre el bajo suenan una 2ª y una 4ª (y una 6ª). 6/5 es la primera y 4/3 la segunda.",
        "Third inversion: above the bass sound a 2nd and a 4th (and a 6th). 6/5 is first inversion and 4/3 second.",
      ),
    },
    {
      topic: "numerals.functions",
      prompt: tx(
        "¿Qué grados tienen función de subdominante?",
        "Which degrees have subdominant function?",
      ),
      options: [
        tx("IV y ii", "IV and ii"),
        tx("V y vii°", "V and vii°"),
        tx("I y vi", "I and vi"),
        tx("III y VII", "III and VII"),
      ],
      explanation: tx(
        "Preparan la dominante. V y vii° son de dominante; I y vi, de tónica.",
        "They prepare the dominant. V and vii° are dominants; I and vi, tonics.",
      ),
    },
    {
      topic: "numerals.functions",
      prompt: tx(
        "¿Cuál es el orden típico de las funciones en una frase tonal?",
        "What is the typical order of functions in a tonal phrase?",
      ),
      options: [
        tx("Tónica, subdominante, dominante, tónica", "Tonic, subdominant, dominant, tonic"),
        tx("Tónica, dominante, subdominante, tónica", "Tonic, dominant, subdominant, tonic"),
        tx("Dominante, tónica, subdominante", "Dominant, tonic, subdominant"),
        tx("Subdominante, tónica, dominante", "Subdominant, tonic, dominant"),
      ],
      explanation: tx(
        "Reposo, preparación, tensión y vuelta al reposo: I – IV – V – I.",
        "Rest, preparation, tension and back to rest: I – IV – V – I.",
      ),
    },
  ],
};
