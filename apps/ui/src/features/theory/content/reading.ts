import { md, tx } from "../text";
import type { Section } from "../topics";

export const reading: Section = {
  id: "reading",
  title: tx("Leer un análisis", "Reading an analysis"),
  summary: tx(
    "Cómo está organizado el análisis de cada canción y qué enseña cada capa.",
    "How each song's analysis is laid out and what each layer shows.",
  ),
  topics: [
    {
      id: "reading.layout",
      title: tx("Cómo se lee un análisis", "How to read an analysis"),
      body: tx(
        md`
          Cada canción analizada se divide en **secciones** (Introducción, A, B, Coda…) en el
          orden de la partitura. Cada sección dice sus compases (cc. 1–8), su tonalidad y la
          página de la partitura donde empieza; un clic en la página abre la partitura al lado.

          Dentro de una sección, cada **compás** es una casilla con su número. En ella están los
          acordes que empiezan en ese compás, de izquierda a derecha: arriba su cifrado
          americano (\`G7/B\`) y debajo su grado en la tonalidad del momento (\`V65\`). Los
          lugares se dan como **c.** (compás) y **t.** (tiempo): «c. 12, t. 3» es el tercer
          tiempo del compás 12, y «t. 2,5» la segunda mitad del segundo tiempo.

          Debajo de las casillas va la lista de **observaciones**: los acordes que llevan una
          nota, las cadencias, las modulaciones, las notas extrañas y la conducción de voces, en
          el orden de la música. Un clic en un compás marca sus observaciones; un clic en una
          observación marca su compás. El icono del libro junto a una observación abre aquí su
          explicación.

          Los compases son los de la partitura guardada con la canción, con la anacrusa contada
          como la cuente ella. El análisis está escrito a mano a partir de la partitura y de
          análisis publicados, que se citan al final como fuentes.
        `,
        md`
          Each analysed song is split into **sections** (Introduction, A, B, Coda…) in the order
          of the score. Each section gives its bars (bb. 1–8), its key and the page of the score
          where it starts; clicking the page opens the score beside it.

          Within a section, each **bar** is a cell with its number. It holds the chords that
          start in that bar, from left to right: their chord symbol above (\`G7/B\`) and their
          Roman numeral in the key of the moment below (\`V65\`). Places are given as **b.**
          (bar) and beat: "b. 12, beat 3" is the third beat of bar 12, and "beat 2.5" the second
          half of the second beat.

          Under the cells comes the list of **remarks**: chords with a note, cadences,
          modulations, non-chord tones and voice leading, in the order of the music. Clicking a
          bar marks its remarks; clicking a remark marks its bar. The book icon beside a remark
          opens its explanation here.

          Bars are those of the score saved with the song, a pickup counted as the score counts
          it. The analysis is written by hand from the score and from published analyses, which
          are listed at the end as sources.
        `,
      ),
    },
    {
      id: "reading.layers",
      title: tx("Las capas", "The layers"),
      body: tx(
        md`
          El análisis tiene siete capas, que se enseñan u ocultan con sus botones encima de las
          secciones:

          | Capa | Qué muestra | Para entenderla |
          | --- | --- | --- |
          | Acordes | El cifrado americano: \`Am\`, \`G7/B\`, \`F#ø7\` | [Cifrado americano](#chords.symbols) |
          | Grados | El número romano en la tonalidad del momento: \`V65/V\` | [Números romanos](#numerals.roman) |
          | Funciones | El color del grado: azul tónica, verde subdominante, rojo dominante | [Funciones tonales](#numerals.functions) |
          | Cadencias | Una etiqueta donde cierra una frase: Perfecta, Semicadencia… | [Cadencias](#cadences.authentic) |
          | Modulaciones | «→ Sol mayor» donde empieza la tonalidad nueva | [Modulación](#modulation.tonicization) |
          | Notas extrañas | «♪ 2»: cuántas hay en el compás | [Notas extrañas](#tones.intro) |
          | Conducción de voces | «⇅ 1»: cuántas observaciones hay | [Conducción de voces](#voices.intro) |

          Para leer solo la armonía, deja Acordes y Grados. Para estudiar la forma, Cadencias y
          Modulaciones: las cadencias cierran las frases y las modulaciones separan las
          secciones.
        `,
        md`
          The analysis has seven layers, shown or hidden with their buttons above the sections:

          | Layer | What it shows | To understand it |
          | --- | --- | --- |
          | Chords | The chord symbol: \`Am\`, \`G7/B\`, \`F#ø7\` | [Chord symbols](#chords.symbols) |
          | Numerals | The Roman numeral in the key of the moment: \`V65/V\` | [Roman numerals](#numerals.roman) |
          | Functions | The numeral's colour: blue tonic, green subdominant, red dominant | [Harmonic functions](#numerals.functions) |
          | Cadences | A tag where a phrase closes: Perfect, Half… | [Cadences](#cadences.authentic) |
          | Modulations | "→ G major" where the new key starts | [Modulation](#modulation.tonicization) |
          | Non-chord tones | "♪ 2": how many there are in the bar | [Non-chord tones](#tones.intro) |
          | Voice leading | "⇅ 1": how many remarks there are | [Voice leading](#voices.intro) |

          To read the harmony alone, keep Chords and Numerals. To study the form, Cadences and
          Modulations: cadences close the phrases and modulations divide the sections.
        `,
      ),
    },
  ],
  questions: [
    {
      topic: "reading.layout",
      prompt: tx(
        "¿Qué quiere decir «c. 12, t. 3» en un análisis?",
        'What does "b. 12, beat 3" mean in an analysis?',
      ),
      options: [
        tx("El tercer tiempo del compás 12", "The third beat of bar 12"),
        tx("El compás 12 de la tercera sección", "Bar 12 of the third section"),
        tx("La página 12 de la partitura, tercer sistema", "Page 12 of the score, third system"),
        tx("Doce compases en tres por cuatro", "Twelve bars in three-four"),
      ],
      explanation: tx(
        "c. es el compás y t. el tiempo dentro de él, contado como lo escribe la partitura.",
        "b. is the bar, and the beat is counted within it as the score writes it.",
      ),
    },
    {
      topic: "reading.layers",
      prompt: tx(
        "En la capa de funciones, ¿de qué color se pinta un acorde de dominante?",
        "In the functions layer, what colour is a dominant chord?",
      ),
      options: [tx("Rojo", "Red"), tx("Azul", "Blue"), tx("Verde", "Green"), tx("Ámbar", "Amber")],
      explanation: tx(
        "Azul es tónica, verde subdominante y rojo dominante.",
        "Blue is tonic, green subdominant and red dominant.",
      ),
    },
    {
      topic: "reading.layers",
      prompt: tx(
        "¿Qué indica «♪ 2» en la casilla de un compás?",
        'What does "♪ 2" in a bar\'s cell mean?',
      ),
      options: [
        tx(
          "Que hay dos notas extrañas en ese compás",
          "That there are two non-chord tones in that bar",
        ),
        tx("Que el compás tiene dos tiempos", "That the bar has two beats"),
        tx("Que suenan dos acordes", "That two chords sound"),
        tx("Que es la segunda vez que se repite", "That it is the second time it repeats"),
      ],
      explanation: tx(
        "La capa de notas extrañas cuenta las del compás; un clic en él las lista debajo.",
        "The non-chord tones layer counts those in the bar; clicking it lists them below.",
      ),
    },
  ],
};
