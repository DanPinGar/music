import { md, tx } from "../text";
import type { Section } from "../topics";

export const cadences: Section = {
  id: "cadences",
  title: tx("Cadencias", "Cadences"),
  summary: tx(
    "Cómo terminan las frases: cadencias perfectas e imperfectas, semicadencias, la plagal y la rota.",
    "How phrases end: perfect and imperfect authentic cadences, half cadences, plagal and deceptive.",
  ),
  topics: [
    {
      id: "cadences.authentic",
      title: tx("Cadencia perfecta e imperfecta", "Perfect and imperfect authentic cadences"),
      body: tx(
        md`
          Una **cadencia** es el final de una frase: dos acordes que le dan un punto de reposo,
          como la puntuación a un texto. La más fuerte es la **auténtica**, de dominante a tónica
          (\`V\` o \`V7\` → \`I\`). Puede ser:

          - **Perfecta**: \`V\` → \`I\` los dos en estado fundamental y con la **tónica en la voz
            más aguda** al final. Es un punto final: cierra frases, secciones y piezas.
          - **Imperfecta**: también \`V\` → \`I\`, pero más débil: algún acorde invertido (\`V65\`
            → \`I\`), la 3ª o la 5ª arriba en el acorde final, o \`viio\` en lugar de \`V\`. Es como
            un punto y coma: cierra, pero pide continuar.

          Antes del V suele venir un acorde de subdominante (\`IV\`, \`ii6\`) o el
          [seis-cuatro cadencial](#chromatic.cadential64).
        `,
        md`
          A **cadence** is the end of a phrase: two chords that give it a point of rest, as
          punctuation does for a text. The strongest is the **authentic** cadence, from dominant
          to tonic (\`V\` or \`V7\` → \`I\`). It can be:

          - **Perfect**: \`V\` → \`I\`, both in root position, with the **tonic in the top voice**
            at the end. It is a full stop: it closes phrases, sections and pieces.
          - **Imperfect**: also \`V\` → \`I\`, but weaker: a chord inverted (\`V65\` → \`I\`), the
            3rd or 5th on top of the final chord, or \`viio\` instead of \`V\`. It is like a
            semicolon: it closes, but asks to go on.

          Before V there usually comes a subdominant chord (\`IV\`, \`ii6\`) or the [cadential
          six-four](#chromatic.cadential64).
        `,
      ),
      examples: [
        {
          notes: "F3 F4 A4 C5 =IV ^F, G3 F4 G4 B4 =V7 ^G7, C3:2 E4:2 G4:2 C5:2 =I ^C",
          key: "C major",
          caption: tx(
            "Perfecta: `V7` – `I` en estado fundamental, con Do arriba.",
            "Perfect: `V7` – `I` in root position, with C on top.",
          ),
        },
        {
          notes: "C3 G4 C5 E5 =I ^C, B2 G4 D5 F5 =V65 ^G7/B, C3:2 G4:2 C5:2 E5:2 =I ^C",
          key: "C major",
          caption: tx(
            "Imperfecta: la dominante invertida (`V65`) y Mi arriba al final.",
            "Imperfect: the dominant inverted (`V65`) and E on top at the end.",
          ),
        },
      ],
      find: { cadence: ["perfect_authentic", "imperfect_authentic"] },
    },
    {
      id: "cadences.half",
      title: tx("Semicadencia", "Half cadence"),
      body: tx(
        md`
          Una **semicadencia** termina en la **dominante**: la frase se para en \`V\`, en
          suspenso, como una pregunta. Puede llegar desde cualquier acorde (\`I\`, \`IV\`, \`ii6\`,
          \`V/V\`…). Es típica al final de la primera mitad de un [período](#form.phrase), que
          la segunda mitad contesta con una cadencia perfecta.
        `,
        md`
          A **half cadence** ends on the **dominant**: the phrase stops on \`V\`, in suspense,
          like a question. It can come from any chord (\`I\`, \`IV\`, \`ii6\`, \`V/V\`…). It is
          typical at the end of the first half of a [period](#form.phrase), which the second half
          answers with a perfect cadence.
        `,
      ),
      examples: [
        {
          notes: "C3 E4 G4 C5 =I ^C, F3 F4 A4 C5 =IV ^F, G3:2 D4:2 G4:2 B4:2 =V ^G",
          key: "C major",
          caption: tx(
            "Semicadencia: la frase se para en `V`.",
            "Half cadence: the phrase stops on `V`.",
          ),
        },
      ],
      find: { cadence: ["half"] },
    },
    {
      id: "cadences.phrygian",
      title: tx("Semicadencia frigia", "Phrygian half cadence"),
      body: tx(
        md`
          Una semicadencia especial de las tonalidades menores: \`iv6\` → \`V\`. El bajo **baja
          un semitono** (Fa → Mi en La menor) mientras la voz de arriba sube a la dominante, en
          movimiento contrario. El semitono descendente en el bajo recuerda al modo frigio, y de
          ahí su nombre. Es muy barroca: cierra a menudo un movimiento lento antes del siguiente.
        `,
        md`
          A special half cadence of minor keys: \`iv6\` → \`V\`. The bass **falls a half step**
          (F → E in A minor) while the top voice rises to the dominant, in contrary motion. The
          falling half step in the bass recalls the Phrygian mode, hence its name. It is very
          Baroque: it often ends a slow movement before the next.
        `,
      ),
      examples: [
        {
          notes: "A2 C4 A4 E5 =i ^Am, F3 D4 A4 D5 =iv6 ^Dm/F, E3:2 B3:2 G#4:2 E5:2 =V ^E",
          key: "A minor",
          caption: tx("Fa → Mi en el bajo, Re → Mi arriba.", "F → E in the bass, D → E on top."),
        },
      ],
      find: { cadence: ["phrygian"] },
    },
    {
      id: "cadences.plagal",
      title: tx("Cadencia plagal", "Plagal cadence"),
      body: tx(
        md`
          La **cadencia plagal** va de **subdominante a tónica**: \`IV\` → \`I\` (o \`iv\` → \`I\`
          con intercambio modal). Es la del «amén» de los himnos. Más suave que la auténtica,
          porque no tiene sensible, suele venir **después** de una cadencia perfecta, como una
          confirmación del final.
        `,
        md`
          The **plagal cadence** goes from **subdominant to tonic**: \`IV\` → \`I\` (or \`iv\` →
          \`I\` with mixture). It is the "amen" of hymns. Softer than the authentic cadence,
          since it has no leading tone, it usually comes **after** a perfect cadence, as a
          confirmation of the ending.
        `,
      ),
      examples: [
        {
          notes: "C3 E4 G4 C5 =I ^C, F3 F4 A4 C5 =IV ^F, C3:2 E4:2 G4:2 C5:2 =I ^C",
          key: "C major",
          caption: tx("`IV` – `I`: el «amén».", '`IV` – `I`: the "amen".'),
        },
      ],
      find: { cadence: ["plagal"] },
    },
    {
      id: "cadences.deceptive",
      title: tx("Cadencia rota", "Deceptive cadence"),
      body: tx(
        md`
          En la **cadencia rota** (o interrumpida) la dominante promete la tónica y va a **otro
          acorde**, casi siempre \`vi\` (\`VI\` en menor): \`V\` → \`vi\`. La sensible sube a la
          tónica igual, pero el bajo sube un grado en lugar de bajar a la tónica. Es una sorpresa
          que alarga la frase: después suele venir otra vez la cadencia, ahora perfecta.
        `,
        md`
          In a **deceptive cadence** (or interrupted cadence) the dominant promises the tonic and
          goes to **another chord**, nearly always \`vi\` (\`VI\` in minor): \`V\` → \`vi\`. The
          leading tone still rises to the tonic, but the bass rises a step instead of falling to
          the tonic. It is a surprise that stretches the phrase: the cadence usually comes again
          afterwards, this time perfect.
        `,
      ),
      examples: [
        {
          notes: "F3 D4 F4 A4 =ii6 ^Dm/F, G3 D4 F4 B4 =V7 ^G7, A3:2 C4:2 E4:2 C5:2 =vi ^Am",
          key: "C major",
          caption: tx(
            "`V7` – `vi`: Si sube a Do, pero el bajo va a La.",
            "`V7` – `vi`: B rises to C, but the bass goes to A.",
          ),
        },
      ],
      find: { cadence: ["deceptive"] },
    },
  ],
  questions: [
    {
      topic: "cadences.authentic",
      prompt: tx(
        "¿Qué hace falta para que una cadencia auténtica sea perfecta?",
        "What makes an authentic cadence perfect?",
      ),
      options: [
        tx(
          "V e I en estado fundamental y la tónica arriba al final",
          "V and I in root position and the tonic on top at the end",
        ),
        tx("Basta con que vaya de V a I", "Going from V to I is enough"),
        tx("Que el V lleve séptima", "V having a seventh"),
        tx("Que acabe en el tiempo fuerte", "Ending on a strong beat"),
      ],
      explanation: tx(
        "Si algún acorde está invertido o la voz de arriba acaba en la 3ª o la 5ª, es imperfecta.",
        "If a chord is inverted or the top voice ends on the 3rd or 5th, it is imperfect.",
      ),
    },
    {
      topic: "cadences.half",
      prompt: tx(
        "¿En qué acorde termina una semicadencia?",
        "Which chord does a half cadence end on?",
      ),
      options: [
        tx("En la dominante (V)", "The dominant (V)"),
        tx("En la tónica (I)", "The tonic (I)"),
        tx("En la subdominante (IV)", "The subdominant (IV)"),
        tx("En el vi", "vi"),
      ],
      explanation: tx(
        "Se para en V, en suspenso, como una pregunta.",
        "It stops on V, in suspense, like a question.",
      ),
    },
    {
      topic: "cadences.plagal",
      prompt: tx("¿Qué acordes forman la cadencia plagal?", "Which chords make a plagal cadence?"),
      options: [
        tx("IV – I", "IV – I"),
        tx("V – I", "V – I"),
        tx("ii – V", "ii – V"),
        tx("V – vi", "V – vi"),
      ],
      explanation: tx(
        "De subdominante a tónica: el «amén».",
        'From subdominant to tonic: the "amen".',
      ),
    },
    {
      topic: "cadences.deceptive",
      prompt: tx("¿Qué cadencia es V – vi?", "Which cadence is V – vi?"),
      options: [
        tx("Rota", "Deceptive"),
        tx("Plagal", "Plagal"),
        tx("Semicadencia", "Half cadence"),
        tx("Imperfecta", "Imperfect authentic"),
      ],
      explanation: tx(
        "La dominante promete la tónica y va al vi, que la sustituye.",
        "The dominant promises the tonic and goes to vi, which stands in for it.",
      ),
    },
    {
      topic: "cadences.phrygian",
      prompt: tx("¿Qué es la semicadencia frigia?", "What is the Phrygian half cadence?"),
      options: [
        tx(
          "iv6 – V en menor, con el bajo bajando un semitono",
          "iv6 – V in minor, with the bass falling a half step",
        ),
        tx("ii – V en mayor", "ii – V in major"),
        tx("V – i en el modo frigio", "V – i in the Phrygian mode"),
        tx("IV – I en menor", "IV – I in minor"),
      ],
      explanation: tx(
        "En La menor, Fa → Mi en el bajo mientras arriba se sube a Mi.",
        "In A minor, F → E in the bass while the top rises to E.",
      ),
    },
  ],
};
