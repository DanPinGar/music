import { md, tx } from "../text";
import type { Section } from "../topics";

export const form: Section = {
  id: "form",
  title: tx("Forma y textura", "Form and texture"),
  summary: tx(
    "Frases, períodos y secciones; las formas de las piezas de la biblioteca y sus texturas de piano.",
    "Phrases, periods and sections; the forms of the library's pieces and their piano textures.",
  ),
  topics: [
    {
      id: "form.phrase",
      title: tx("Motivo, frase y período", "Motif, phrase and period"),
      body: tx(
        md`
          - Un **motivo** es la idea más pequeña reconocible: unas pocas notas con un ritmo propio
            (las cuatro primeras de Para Elisa).
          - Una **frase** es una unidad completa que termina en una [cadencia](#cadences.authentic),
            a menudo de 4 u 8 compases.
          - Un **período** son dos frases emparejadas: el **antecedente**, que acaba de forma
            abierta (semicadencia o cadencia imperfecta), y el **consecuente**, que empieza igual y
            cierra con una cadencia perfecta. Como una pregunta y su respuesta.

          Por eso las cadencias del análisis marcan la forma: cada una cierra una frase, y las
          perfectas cierran las secciones.
        `,
        md`
          - A **motif** is the smallest recognisable idea: a few notes with their own rhythm (the
            first four of Für Elise).
          - A **phrase** is a complete unit ending in a [cadence](#cadences.authentic), often 4 or
            8 bars long.
          - A **period** is two paired phrases: the **antecedent**, which ends openly (a half or
            imperfect cadence), and the **consequent**, which starts the same way and closes with a
            perfect cadence. Like a question and its answer.

          That is why the analysis's cadences mark the form: each one closes a phrase, and the
          perfect ones close sections.
        `,
      ),
    },
    {
      id: "form.sections",
      title: tx("Secciones y formas", "Sections and forms"),
      body: tx(
        md`
          El análisis nombra las secciones con **letras**: A, B, C… para las partes distintas; A′
          (A prima) para una vuelta de A con cambios. Además hay **introducción**, **puente**
          (transición entre secciones), **coda** (el final añadido tras la última sección) y
          **codetta** (una coda breve). Algunas formas habituales:

          - **Binaria** (A B): dos mitades, cada una repetida, típica de las danzas barrocas y del
            Aria de las Variaciones Goldberg.
          - **Ternaria** (A B A): una sección, otra que contrasta y la vuelta de la primera; la de
            muchos nocturnos.
          - **Rondó** (A B A C A…): un estribillo que vuelve entre episodios distintos, como en
            Para Elisa y el Rondo alla turca.
          - **Tema y variaciones**: un tema que se repite transformado (las Goldberg varían la
            línea del bajo del Aria).
          - **Forma de canción** del jazz (A A B A): estrofas de 8 compases con un puente.
        `,
        md`
          The analysis names sections with **letters**: A, B, C… for different parts; A′ (A
          prime) for a return of A with changes. There are also the **introduction**, the
          **bridge** (a transition between sections), the **coda** (an ending added after the last
          section) and the **codetta** (a short coda). Some common forms:

          - **Binary** (A B): two halves, each repeated, typical of Baroque dances and of the Aria
            of the Goldberg Variations.
          - **Ternary** (A B A): a section, a contrasting one and the return of the first; that of
            many nocturnes.
          - **Rondo** (A B A C A…): a refrain returning between different episodes, as in Für
            Elise and the Rondo alla turca.
          - **Theme and variations**: a theme repeated in new guises (the Goldberg variations vary
            the Aria's bass line).
          - **Song form** in jazz (A A B A): 8-bar strains with a bridge.
        `,
      ),
    },
    {
      id: "form.fugue",
      title: tx("Preludio y fuga", "Prelude and fugue"),
      body: tx(
        md`
          Una **fuga** es una pieza en contrapunto a varias voces sobre un **sujeto** (su tema):

          - **Exposición**: las voces entran una a una con el sujeto, alternando con la
            **respuesta**, que es el sujeto en la dominante (**real** si se transporta exacto,
            **tonal** si se ajusta para no salir de la tonalidad).
          - **Contrasujeto**: la línea que acompaña al sujeto cuando entra la voz siguiente.
          - **Episodios**: pasajes sin el sujeto completo, a menudo progresiones que modulan.
          - **Stretto**: entradas del sujeto que se solapan, empezando una antes de que acabe la
            anterior.
          - Al final suelen venir una **pedal** de dominante o de tónica y la cadencia.

          El **preludio** que la precede es más libre: el de Do mayor del primer libro de *El clave
          bien temperado* es un único arpegio que recorre una progresión de acordes, y su fuga, a
          cuatro voces, es famosa por sus strettos.
        `,
        md`
          A **fugue** is a contrapuntal piece in several voices on a **subject** (its theme):

          - **Exposition**: the voices enter one by one with the subject, alternating with the
            **answer**, which is the subject on the dominant (**real** if transposed exactly,
            **tonal** if adjusted to stay in the key).
          - **Countersubject**: the line accompanying the subject when the next voice enters.
          - **Episodes**: passages without the whole subject, often modulating sequences.
          - **Stretto**: overlapping entries of the subject, one starting before the last has
            ended.
          - At the end there is often a dominant or tonic **pedal** and the cadence.

          The **prelude** before it is freer: the C major one of the first book of *The
          Well-Tempered Clavier* is a single arpeggio pattern running through a chord progression,
          and its four-voice fugue is famous for its strettos.
        `,
      ),
    },
    {
      id: "form.textures",
      title: tx("Texturas de piano", "Piano textures"),
      body: tx(
        md`
          La misma armonía suena muy distinta según cómo la reparte el piano:

          - **Melodía acompañada**: una melodía arriba y los acordes debajo, a menudo en
            **arpegios** (los nocturnos de Chopin, Claro de luna).
          - **Bajo de Alberti**: los acordes de la mano izquierda partidos en el orden grave –
            agudo – medio – agudo (Do Sol Mi Sol), típico del Clasicismo.
          - **Coral**: acordes en bloque, una voz por nota, como en un himno.
          - **Contrapunto**: varias voces independientes, como en la fuga o el Solfeggietto.
          - **Stride**: la mano izquierda alterna un bajo grave en los tiempos 1 y 3 con un acorde
            en el registro medio en los tiempos 2 y 4, mientras la derecha toca la melodía (Fats
            Waller, Passwonky).

          Al leer el análisis, los acordes son los de toda la textura: en un arpegio el acorde dura
          lo que dura el arpegio, y las notas de la melodía que no son de él son notas extrañas.
        `,
        md`
          The same harmony sounds very different depending on how the piano lays it out:

          - **Melody and accompaniment**: a melody on top and the chords below, often in
            **arpeggios** (Chopin's nocturnes, Clair de lune).
          - **Alberti bass**: the left hand's chords broken in the order low – high – middle –
            high (C G E G), typical of Classical style.
          - **Chorale**: block chords, one voice per note, as in a hymn.
          - **Counterpoint**: several independent voices, as in a fugue or the Solfeggietto.
          - **Stride**: the left hand alternates a low bass on beats 1 and 3 with a chord in the
            middle register on beats 2 and 4, while the right hand plays the melody (Fats Waller,
            Passwonky).

          When reading the analysis, the chords are those of the whole texture: in an arpeggio the
          chord lasts as long as the arpeggio, and melody notes outside it are non-chord tones.
        `,
      ),
      examples: [
        {
          notes:
            "C3:0.5, G3:0.5, E3:0.5, G3:0.5, C3:0.5, G3:0.5, E3:0.5, G3:0.5 | B2:0.5, G3:0.5, D3:0.5, G3:0.5, C3:2 G3:2 E3:2",
          key: "C major",
          caption: tx("Bajo de Alberti.", "Alberti bass."),
          tempo: 80,
        },
        {
          notes: "C2 ^C7, E3 G3 Bb3, G2, E3 G3 Bb3 | F2 ^F6, A3 C4 D4, C3, A3 C4 D4",
          key: "C major",
          caption: tx(
            "Mano izquierda de stride: bajo en los tiempos 1 y 3, acorde en el 2 y el 4.",
            "A stride left hand: bass on beats 1 and 3, a chord on 2 and 4.",
          ),
          tempo: 110,
        },
      ],
    },
  ],
  questions: [
    {
      topic: "form.phrase",
      prompt: tx(
        "¿Qué forman un antecedente y un consecuente?",
        "What do an antecedent and a consequent make?",
      ),
      options: [
        tx("Un período", "A period"),
        tx("Un motivo", "A motif"),
        tx("Un rondó", "A rondo"),
        tx("Una fuga", "A fugue"),
      ],
      explanation: tx(
        "El antecedente acaba abierto (semicadencia) y el consecuente cierra con una cadencia perfecta.",
        "The antecedent ends openly (a half cadence) and the consequent closes with a perfect cadence.",
      ),
    },
    {
      topic: "form.sections",
      prompt: tx("¿Qué esquema tiene la forma rondó?", "What shape does rondo form have?"),
      options: [
        tx("A B A C A", "A B A C A"),
        tx("A B", "A B"),
        tx("A A B A", "A A B A"),
        tx("A B C D", "A B C D"),
      ],
      explanation: tx(
        "Un estribillo (A) que vuelve entre episodios distintos, como en Para Elisa.",
        "A refrain (A) returning between different episodes, as in Für Elise.",
      ),
    },
    {
      topic: "form.sections",
      prompt: tx("¿Qué es una coda?", "What is a coda?"),
      options: [
        tx("Un final añadido tras la última sección", "An ending added after the last section"),
        tx("La primera sección de una pieza", "The first section of a piece"),
        tx("La repetición de la exposición", "The repeat of the exposition"),
        tx("Una transición entre dos secciones", "A transition between two sections"),
      ],
      explanation: tx(
        "La transición entre secciones es un puente; la coda cierra la pieza.",
        "A transition between sections is a bridge; the coda closes the piece.",
      ),
    },
    {
      topic: "form.fugue",
      prompt: tx("En una fuga, ¿qué es la respuesta?", "In a fugue, what is the answer?"),
      options: [
        tx(
          "El sujeto en la dominante, en la segunda voz que entra",
          "The subject on the dominant, in the second voice to enter",
        ),
        tx("La línea que acompaña al sujeto", "The line accompanying the subject"),
        tx("Un pasaje sin el sujeto", "A passage without the subject"),
        tx("La última entrada del sujeto", "The last entry of the subject"),
      ],
      explanation: tx(
        "La línea que acompaña es el contrasujeto; los pasajes sin sujeto, episodios.",
        "The accompanying line is the countersubject; passages without the subject are episodes.",
      ),
    },
    {
      topic: "form.fugue",
      prompt: tx("¿Qué es un stretto?", "What is a stretto?"),
      options: [
        tx("Entradas del sujeto que se solapan", "Overlapping entries of the subject"),
        tx("Un pasaje más rápido al final", "A faster passage at the end"),
        tx("Una cadencia muy breve", "A very short cadence"),
        tx("El sujeto invertido", "The subject turned upside down"),
      ],
      explanation: tx(
        "Una voz empieza el sujeto antes de que la anterior lo acabe.",
        "A voice starts the subject before the previous one has finished it.",
      ),
    },
    {
      topic: "form.textures",
      prompt: tx(
        "En el stride, ¿qué hace la mano izquierda?",
        "In stride, what does the left hand do?",
      ),
      options: [
        tx(
          "Alterna un bajo grave en 1 y 3 con un acorde en 2 y 4",
          "Alternates a low bass on 1 and 3 with a chord on 2 and 4",
        ),
        tx("Toca arpegios continuos", "Plays continuous arpeggios"),
        tx("Toca la melodía en octavas", "Plays the melody in octaves"),
        tx("Mantiene una nota pedal", "Holds a pedal point"),
      ],
      explanation: tx(
        "Es el piano de Harlem de los años veinte y treinta: Fats Waller, James P. Johnson.",
        "It is the Harlem piano of the 1920s and 30s: Fats Waller, James P. Johnson.",
      ),
    },
  ],
};
