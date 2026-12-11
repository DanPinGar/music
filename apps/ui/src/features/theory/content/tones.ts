import { md, tx } from "../text";
import type { Section } from "../topics";

export const tones: Section = {
  id: "tones",
  title: tx("Notas extrañas", "Non-chord tones"),
  summary: tx(
    "Las notas que no son del acorde: de paso, bordaduras, retardos, apoyaturas, escapadas, anticipaciones y pedales.",
    "Notes outside the chord: passing and neighbour tones, suspensions, appoggiaturas, escape tones, anticipations and pedals.",
  ),
  topics: [
    {
      id: "tones.intro",
      title: tx("Qué es una nota extraña", "What a non-chord tone is"),
      body: tx(
        md`
          Una **nota extraña** (o nota de adorno) es una nota que suena contra un acorde sin
          pertenecer a él. Casi siempre es disonante y se mueve enseguida a una nota del acorde.
          Se clasifican por **cómo llegan** a ella, **cómo salen** y si caen en **tiempo fuerte**
          (acentuadas) o débil:

          | Nota | Llega | Sale | Acentuada |
          | --- | --- | --- | --- |
          | [De paso](#tones.passing) | por grado | por grado, en la misma dirección | casi nunca |
          | [Bordadura](#tones.neighbor) | por grado | por grado, volviendo | no |
          | [Doble bordadura](#tones.changing) | por grado | salta a la otra bordadura y vuelve | no |
          | [Apoyatura](#tones.appoggiatura) | por salto | por grado | sí |
          | [Escapada](#tones.escape) | por grado | por salto, al revés | no |
          | [Retardo](#tones.suspension) | se mantiene del acorde anterior | por grado, bajando | sí |
          | [Retardo ascendente](#tones.retardation) | se mantiene | por grado, subiendo | sí |
          | [Anticipación](#tones.anticipation) | por grado o salto | se mantiene: es del acorde siguiente | no |
          | [Nota pedal](#tones.pedal) | se mantiene (en el bajo) | mientras cambian los acordes | — |

          En los ejemplos de esta sección la nota extraña va en ámbar, con su abreviatura encima.
        `,
        md`
          A **non-chord tone** (or embellishing tone) is a note that sounds against a chord
          without belonging to it. It is nearly always dissonant and soon moves to a chord tone.
          They are classified by **how they are approached**, **how they are left** and whether
          they fall on a **strong beat** (accented) or a weak one:

          | Tone | Approached | Left | Accented |
          | --- | --- | --- | --- |
          | [Passing](#tones.passing) | by step | by step, same direction | rarely |
          | [Neighbour](#tones.neighbor) | by step | by step, turning back | no |
          | [Changing tones](#tones.changing) | by step | leaps to the other neighbour and back | no |
          | [Appoggiatura](#tones.appoggiatura) | by leap | by step | yes |
          | [Escape tone](#tones.escape) | by step | by leap, the other way | no |
          | [Suspension](#tones.suspension) | held from the chord before | by step, falling | yes |
          | [Retardation](#tones.retardation) | held | by step, rising | yes |
          | [Anticipation](#tones.anticipation) | by step or leap | held: it belongs to the next chord | no |
          | [Pedal point](#tones.pedal) | held (in the bass) | while the chords change | — |

          In this section's examples the non-chord tone is amber, with its abbreviation above.
        `,
      ),
    },
    {
      id: "tones.passing",
      title: tx("Nota de paso", "Passing tone"),
      body: tx(
        md`
          Rellena por grados el hueco entre dos notas de acorde distintas: Do – **Re** – Mi. Llega
          y sale por grado en la misma dirección, y suele caer en parte débil. Si cae en tiempo
          fuerte es una **nota de paso acentuada**. Dos seguidas rellenan una cuarta (Do – Re – Mi
          – Fa).
        `,
        md`
          It fills in by step the gap between two different chord tones: C – **D** – E. It is
          approached and left by step in the same direction, and usually falls on a weak part of
          the beat. On a strong beat it is an **accented passing tone**. Two in a row fill a fourth
          (C – D – E – F).
        `,
      ),
      examples: [
        {
          notes: "C3:2 G3:2 E4:2 C5 =I ^C, D5!p, A2:2 A3:2 C4:2 E5:2 =vi ^Am",
          key: "C major",
          caption: tx(
            "Do – Re – Mi: Re pasa entre dos notas de acorde.",
            "C – D – E: D passes between two chord tones.",
          ),
        },
      ],
      find: { tone: ["passing"] },
    },
    {
      id: "tones.neighbor",
      title: tx("Bordadura", "Neighbour tone"),
      body: tx(
        md`
          Sale de una nota de acorde por grado y **vuelve a ella**: Mi – **Fa** – Mi (bordadura
          superior) o Mi – **Re** – Mi (inferior). Adorna una nota que se mantiene.
        `,
        md`
          It steps away from a chord tone and **comes back to it**: E – **F** – E (upper
          neighbour) or E – **D** – E (lower). It embellishes a note that stays.
        `,
      ),
      examples: [
        {
          notes: "C3:3 G3:3 C4:3 E5 =I ^C, F5!n, E5",
          key: "C major",
          caption: tx("Mi – Fa – Mi: bordadura superior.", "E – F – E: upper neighbour."),
        },
      ],
      find: { tone: ["neighbor"] },
    },
    {
      id: "tones.changing",
      title: tx("Doble bordadura", "Changing tones"),
      body: tx(
        md`
          Las dos bordaduras seguidas, la superior y la inferior (o al revés), antes de volver a la
          nota de acorde: Do – **Re** – **Si** – Do. Rodea la nota que adorna.
        `,
        md`
          Both neighbours in a row, upper and lower (or the other way round), before returning to
          the chord tone: C – **D** – **B** – C. It circles the note it embellishes.
        `,
      ),
      examples: [
        {
          notes: "C3:4 G3:4 E4:4 C5 =I ^C, D5!c, B4!c, C5",
          key: "C major",
          caption: tx("Do – Re – Si – Do.", "C – D – B – C."),
        },
      ],
      find: { tone: ["changing"] },
    },
    {
      id: "tones.suspension",
      title: tx("Retardo", "Suspension"),
      body: tx(
        md`
          Una nota del acorde anterior **se mantiene** (ligada) cuando cambia el acorde, se vuelve
          disonante en tiempo fuerte y **resuelve bajando por grado**. Tiene tres tiempos:
          **preparación** (consonante), **retardo** (disonante) y **resolución**.

          Se nombran por los intervalos sobre el bajo: **4–3** (el más común, sobre la
          dominante), **7–6**, **9–8** y, en el bajo, **2–3**. Retrasa la llegada del acorde y le
          da expresión: es uno de los recursos más típicos del Barroco.
        `,
        md`
          A note of the previous chord **is held** (tied) when the chord changes, becomes
          dissonant on a strong beat and **resolves down by step**. It has three stages:
          **preparation** (consonant), **suspension** (dissonant) and **resolution**.

          They are named by their intervals above the bass: **4–3** (the commonest, over the
          dominant), **7–6**, **9–8** and, in the bass, **2–3**. It delays the chord's arrival and
          gives it expression: one of the most typical devices of the Baroque.
        `,
      ),
      examples: [
        {
          notes:
            "C3:2 G3:2 E4:2 C5:2~ =I ^C, G2:2 G3:2 D4:2 C5!s =V ^G, B4 | C3:2 G3:2 E4:2 C5:2 =I ^C",
          key: "C major",
          caption: tx(
            "Retardo 4–3: Do se mantiene sobre la dominante y baja a Si.",
            "A 4–3 suspension: C is held over the dominant and falls to B.",
          ),
        },
      ],
      find: { tone: ["suspension"] },
    },
    {
      id: "tones.retardation",
      title: tx("Retardo ascendente", "Retardation"),
      body: tx(
        md`
          Como el retardo, pero **resuelve subiendo** por grado. El caso típico es la sensible
          mantenida sobre el acorde de tónica, que sube a la tónica (7–8).
        `,
        md`
          Like a suspension, but it **resolves upwards** by step. The typical case is the leading
          tone held over the tonic chord, rising to the tonic (7–8).
        `,
      ),
      examples: [
        {
          notes: "G2:2 G3:2 D4:2 B4:2~ =V ^G, C3:2 G3:2 E4:2 B4!r, C5",
          key: "C major",
          caption: tx("Si se mantiene sobre Do y sube a Do.", "B is held over C and rises to C."),
        },
      ],
      find: { tone: ["retardation"] },
    },
    {
      id: "tones.appoggiatura",
      title: tx("Apoyatura", "Appoggiatura"),
      body: tx(
        md`
          Una disonancia **acentuada** que llega **por salto** (sin preparar) y **resuelve por
          grado**, normalmente bajando. Es expresiva, como un suspiro: la tensión cae en el
          tiempo fuerte. El [seis-cuatro cadencial](#chromatic.cadential64) son dos apoyaturas
          sobre la dominante. En sentido amplio, cualquier disonancia acentuada que resuelve por
          grado se llama a menudo apoyatura.
        `,
        md`
          An **accented** dissonance approached **by leap** (unprepared) that **resolves by
          step**, usually falling. It is expressive, like a sigh: the tension falls on the strong
          beat. The [cadential six-four](#chromatic.cadential64) is two appoggiaturas over the
          dominant. Loosely, any accented dissonance resolving by step is often called an
          appoggiatura.
        `,
      ),
      examples: [
        {
          notes: "G2:2 G3:2 D4:2 B4:2 =V ^G | C3:2 G3:2 E4:2 F5!a, E5",
          key: "C major",
          caption: tx(
            "Fa llega saltando desde Si, en tiempo fuerte, y baja a Mi.",
            "F leaps in from B, on the strong beat, and falls to E.",
          ),
        },
      ],
      find: { tone: ["appoggiatura"] },
    },
    {
      id: "tones.escape",
      title: tx("Escapada", "Escape tone"),
      body: tx(
        md`
          Sale de una nota de acorde **por grado** y se va **saltando en dirección contraria** a
          la siguiente nota de acorde: Re – **Mi** – Do. Es débil, sin acento: parece que la
          melodía se «escapa» un momento.
        `,
        md`
          It steps away from a chord tone and **leaps in the opposite direction** to the next
          chord tone: D – **E** – C. It is weak, unaccented: the melody seems to "escape" for a
          moment.
        `,
      ),
      examples: [
        {
          notes: "G2:2 G3:2 B3:2 D5 =V ^G, E5!e, C3:2 G3:2 E4:2 C5:2 =I ^C",
          key: "C major",
          caption: tx(
            "Re – Mi – Do: sube por grado y baja saltando.",
            "D – E – C: up by step, down by leap.",
          ),
        },
      ],
      find: { tone: ["escape"] },
    },
    {
      id: "tones.anticipation",
      title: tx("Anticipación", "Anticipation"),
      body: tx(
        md`
          Una nota del **acorde siguiente** que llega **antes que él**, en la parte débil, y se
          mantiene cuando el acorde llega. Es muy común en las cadencias del Barroco: la tónica
          adelantada en la voz de arriba sobre la dominante.
        `,
        md`
          A note of the **next chord** that arrives **before it**, on a weak part, and stays when
          the chord arrives. It is very common in Baroque cadences: the tonic anticipated in the top
          voice over the dominant.
        `,
      ),
      examples: [
        {
          notes: "G2:2 G3:2 D4:2 B4 =V ^G, C5!ant, C3:2 G3:2 E4:2 C5:2 =I ^C",
          key: "C major",
          caption: tx("Do llega antes que el acorde de Do.", "C arrives before the C chord."),
        },
      ],
      find: { tone: ["anticipation"] },
    },
    {
      id: "tones.pedal",
      title: tx("Nota pedal", "Pedal point"),
      body: tx(
        md`
          Una nota **mantenida** (o repetida) mientras los acordes cambian por encima, chocando con
          algunos. Casi siempre está en el bajo y es la **tónica** (al principio o al final de una
          pieza, como asiento) o la **dominante** (antes de la vuelta del tema, como espera). Una
          pedal arriba se llama invertida.
        `,
        md`
          A note **held** (or repeated) while the chords change above it, clashing with some of
          them. It is nearly always in the bass and is the **tonic** (at the start or end of a
          piece, as a footing) or the **dominant** (before the theme returns, as a wait). A pedal on
          top is called inverted.
        `,
      ),
      examples: [
        {
          notes: "C3:4!ped E4 G4 C5 ^C, F4 A4 C5 ^F/C, F4 G4 B4 ^G7/C, E4 G4 C5 ^C",
          key: "C major",
          caption: tx(
            "Pedal de tónica: Do se mantiene bajo Fa y Sol7.",
            "A tonic pedal: C is held under F and G7.",
          ),
        },
      ],
      find: { tone: ["pedal"] },
    },
  ],
  questions: [
    {
      topic: "tones.passing",
      prompt: tx(
        "¿Cómo llega y sale una nota de paso?",
        "How is a passing tone approached and left?",
      ),
      options: [
        tx("Por grado, en la misma dirección", "By step, in the same direction"),
        tx("Por grado, volviendo a la misma nota", "By step, returning to the same note"),
        tx("Por salto y sale por grado", "By leap, left by step"),
        tx("Se mantiene del acorde anterior", "Held from the previous chord"),
      ],
      explanation: tx(
        "Rellena el hueco entre dos notas de acorde: Do – Re – Mi. Volviendo a la misma nota sería una bordadura.",
        "It fills the gap between two chord tones: C – D – E. Returning to the same note would be a neighbour tone.",
      ),
    },
    {
      topic: "tones.suspension",
      prompt: tx("¿Cómo resuelve un retardo?", "How does a suspension resolve?"),
      options: [
        tx(
          "Bajando por grado, tras mantenerse del acorde anterior",
          "Down by step, after being held from the previous chord",
        ),
        tx("Subiendo por salto", "Up by leap"),
        tx("Volviendo a la nota anterior", "Back to the previous note"),
        tx("No resuelve: se mantiene", "It does not resolve: it stays"),
      ],
      explanation: tx(
        "Preparación, retardo y resolución: en un 4–3, la 4ª sobre el bajo baja a la 3ª. Si sube, es un retardo ascendente.",
        "Preparation, suspension and resolution: in a 4–3, the 4th above the bass falls to the 3rd. If it rises, it is a retardation.",
      ),
    },
    {
      topic: "tones.appoggiatura",
      prompt: tx("¿Qué distingue a una apoyatura?", "What sets an appoggiatura apart?"),
      options: [
        tx(
          "Cae acentuada, llega por salto y resuelve por grado",
          "It is accented, approached by leap and resolved by step",
        ),
        tx(
          "Llega y sale por grado en tiempo débil",
          "It is approached and left by step on a weak beat",
        ),
        tx("Es una nota del acorde siguiente", "It is a note of the next chord"),
        tx("Se mantiene en el bajo", "It is held in the bass"),
      ],
      explanation: tx(
        "La tensión cae en el tiempo fuerte, sin preparar, y se resuelve por grado, casi siempre bajando.",
        "The tension falls on the strong beat, unprepared, and resolves by step, nearly always falling.",
      ),
    },
    {
      topic: "tones.anticipation",
      prompt: tx("¿Qué es una anticipación?", "What is an anticipation?"),
      options: [
        tx(
          "Una nota del acorde siguiente que llega antes que él",
          "A note of the next chord arriving before it",
        ),
        tx("Una nota que se mantiene del acorde anterior", "A note held from the previous chord"),
        tx("La primera nota de la frase", "The first note of the phrase"),
        tx("Una nota de paso acentuada", "An accented passing tone"),
      ],
      explanation: tx(
        "Típica en las cadencias: la tónica en la voz de arriba sobre el V, justo antes del I.",
        "Typical in cadences: the tonic in the top voice over V, just before I.",
      ),
    },
    {
      topic: "tones.pedal",
      prompt: tx("¿Qué es una nota pedal?", "What is a pedal point?"),
      options: [
        tx(
          "Una nota mantenida, casi siempre en el bajo, mientras cambian los acordes",
          "A held note, nearly always in the bass, while the chords change",
        ),
        tx(
          "La nota que toca el pie en el pedal del piano",
          "The note played with the piano's pedal",
        ),
        tx("Una bordadura en el bajo", "A neighbour tone in the bass"),
        tx("La nota más grave del acorde", "The lowest note of the chord"),
      ],
      explanation: tx(
        "Suele ser la tónica o la dominante, y choca con algunos de los acordes que suenan encima.",
        "It is usually the tonic or the dominant, and clashes with some of the chords above.",
      ),
    },
    {
      topic: "tones.escape",
      prompt: tx("¿Cómo se mueve una escapada?", "How does an escape tone move?"),
      options: [
        tx(
          "Sale por grado y vuelve saltando en dirección contraria",
          "Steps away and leaps back the other way",
        ),
        tx("Llega saltando y sale por grado", "Leaps in and steps away"),
        tx("Rodea la nota con las dos bordaduras", "Circles the note with both neighbours"),
        tx("Se mantiene y baja por grado", "Is held and falls by step"),
      ],
      explanation: tx(
        "Re – Mi – Do sobre la cadencia: al revés que la apoyatura, que llega saltando y sale por grado.",
        "D – E – C over the cadence: the reverse of an appoggiatura, which leaps in and steps away.",
      ),
    },
    {
      topic: "tones.changing",
      prompt: tx("¿Qué es una doble bordadura?", "What are changing tones?"),
      options: [
        tx(
          "Las bordaduras superior e inferior seguidas antes de volver",
          "The upper and lower neighbours in a row before returning",
        ),
        tx("Dos notas de paso seguidas", "Two passing tones in a row"),
        tx("Una bordadura repetida dos veces", "A neighbour tone repeated twice"),
        tx("Una bordadura en dos voces a la vez", "A neighbour tone in two voices at once"),
      ],
      explanation: tx(
        "Do – Re – Si – Do: rodea la nota de acorde.",
        "C – D – B – C: it circles the chord tone.",
      ),
    },
  ],
};
