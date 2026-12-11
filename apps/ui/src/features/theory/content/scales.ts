import { md, tx } from "../text";
import type { Section } from "../topics";

export const scales: Section = {
  id: "scales",
  title: tx("Escalas y tonalidades", "Scales and keys"),
  summary: tx(
    "La escala mayor y las menores, los grados, las armaduras, las tonalidades vecinas y la digitación de Hanon.",
    "The major and minor scales, the degrees, key signatures, related keys and Hanon's fingering.",
  ),
  topics: [
    {
      id: "scales.major",
      title: tx("La escala mayor", "The major scale"),
      body: tx(
        md`
          La **escala mayor** sigue siempre el mismo patrón de tonos (T) y semitonos (S):

          **T T S T T T S**

          Do mayor lo cumple con las teclas blancas. Empezando en otra nota hacen falta
          alteraciones para conservar el patrón: Sol mayor necesita Fa♯ para que haya semitono
          entre la séptima y la octava. Esas alteraciones son su **armadura**.

          Una **tonalidad** es más que su escala: es un centro, la **tónica**, hacia el que todo
          tiende, y una jerarquía de acordes alrededor de él. La tonalidad de una sección es la
          que nombra el análisis junto a sus compases.
        `,
        md`
          The **major scale** always follows the same pattern of whole steps (W) and half steps
          (H):

          **W W H W W W H**

          C major keeps it on the white keys. Starting on another note, accidentals are needed to
          keep the pattern: G major needs F♯ so there is a half step between the seventh and the
          octave. Those accidentals are its **key signature**.

          A **key** is more than its scale: it is a centre, the **tonic**, that everything leans
          towards, and a hierarchy of chords around it. A section's key is the one the analysis
          names beside its bars.
        `,
      ),
      examples: [
        {
          notes: "G4, A4, B4, C5, D5, E5, F#5, G5:2",
          key: "G major",
          names: true,
          caption: tx(
            "Sol mayor: el Fa♯ de la armadura mantiene el semitono entre la séptima y la octava.",
            "G major: the F♯ of the key signature keeps the half step between the seventh and the octave.",
          ),
        },
      ],
      scales: true,
    },
    {
      id: "scales.minor",
      title: tx("Las escalas menores", "The minor scales"),
      body: tx(
        md`
          El modo menor tiene tres formas, que comparten la mitad de abajo (T S T T: la tercera
          menor es lo que lo hace menor):

          - **Menor natural**: la escala con la armadura tal cual. La menor: La Si Do Re Mi Fa
            Sol La. Su séptima está a un tono de la tónica, así que no «tira» hacia ella.
          - **Menor armónica**: la séptima elevada (Sol♯ en La menor). Ahora está a un semitono
            de la tónica: es la **sensible**, y da el acorde mayor de dominante (\`E\` en La menor)
            y el de séptima disminuida (\`G#o7\`). Entre la sexta y la séptima queda una 2ª
            aumentada (Fa–Sol♯), su sonido característico.
          - **Menor melódica**: sube con la sexta y la séptima elevadas (Fa♯, Sol♯), para
            evitar esa 2ª aumentada, y baja como la natural.

          La armadura de una tonalidad menor es la de la natural: el Sol♯ de La menor se escribe
          cada vez, y por eso es la alteración que más aparece en su música. La pestaña Escalas de
          cada canción toca la armónica y la melódica de sus tonalidades menores.
        `,
        md`
          The minor mode has three forms, which share their lower half (W H W W: the minor third
          is what makes it minor):

          - **Natural minor**: the scale with the key signature as it is. A minor: A B C D E F G
            A. Its seventh is a whole step below the tonic, so it does not "pull" towards it.
          - **Harmonic minor**: the seventh raised (G♯ in A minor). Now it is a half step below
            the tonic: it is the **leading tone**, and it gives the major dominant chord (\`E\` in
            A minor) and the diminished seventh (\`G#o7\`). Between the sixth and the seventh lies
            an augmented 2nd (F–G♯), its characteristic sound.
          - **Melodic minor**: rises with the sixth and seventh raised (F♯, G♯), to avoid that
            augmented 2nd, and comes down as the natural minor.

          A minor key's signature is that of the natural form: A minor's G♯ is written each
          time, which is why it is the accidental its music shows most. Each song's Scales tab
          plays the harmonic and melodic forms of its minor keys.
        `,
      ),
      examples: [
        {
          notes: "A4, B4, C5, D5, E5, F5, G5, A5:2",
          key: "A minor",
          caption: tx("La menor natural.", "A natural minor."),
        },
        {
          notes: "A4, B4, C5, D5, E5, F5, G#5!, A5:2",
          key: "A minor",
          caption: tx(
            "La menor armónica: la sensible, Sol♯, a un semitono de la tónica.",
            "A harmonic minor: the leading tone, G♯, a half step below the tonic.",
          ),
        },
        {
          notes: "A4, B4, C5, D5, E5, F#5!, G#5!, A5 | G5!, F5!, E5, D5, C5, B4, A4:2",
          key: "A minor",
          caption: tx(
            "La menor melódica: sube con Fa♯ y Sol♯, baja con Sol y Fa naturales.",
            "A melodic minor: up with F♯ and G♯, down with G and F natural.",
          ),
        },
      ],
      scales: true,
    },
    {
      id: "scales.degrees",
      title: tx("Los grados de la escala", "The scale degrees"),
      body: tx(
        md`
          Cada nota de la escala es un **grado**, numerado en romanos desde la tónica, y tiene
          nombre propio:

          | Grado | Nombre | En Do mayor |
          | --- | --- | --- |
          | I | Tónica | Do |
          | II | Supertónica | Re |
          | III | Mediante | Mi |
          | IV | Subdominante | Fa |
          | V | Dominante | Sol |
          | VI | Superdominante (o submediante) | La |
          | VII | Sensible (a un semitono de la tónica) o subtónica (a un tono) | Si |

          Algunos grados tienen **tendencia**: la sensible sube a la tónica, el cuarto grado
          tiende a bajar al tercero, el sexto al quinto. Esas tendencias mueven la armonía: el
          acorde de dominante contiene la sensible y el cuarto grado (Si y Fa en Do), y por eso
          pide resolver en la tónica.

          Los mismos números romanos nombran los **acordes** construidos sobre cada grado (ver
          [Números romanos](#numerals.roman)).
        `,
        md`
          Each note of the scale is a **degree**, numbered in Roman numerals from the tonic, and
          has its own name:

          | Degree | Name | In C major |
          | --- | --- | --- |
          | I | Tonic | C |
          | II | Supertonic | D |
          | III | Mediant | E |
          | IV | Subdominant | F |
          | V | Dominant | G |
          | VI | Submediant | A |
          | VII | Leading tone (a half step below the tonic) or subtonic (a whole step) | B |

          Some degrees have **tendencies**: the leading tone rises to the tonic, the fourth
          degree tends to fall to the third, the sixth to the fifth. Those tendencies drive the
          harmony: the dominant chord holds the leading tone and the fourth degree (B and F in
          C), and that is why it asks to resolve to the tonic.

          The same Roman numerals name the **chords** built on each degree (see
          [Roman numerals](#numerals.roman)).
        `,
      ),
      examples: [
        {
          notes: "C4, D4, E4, F4, G4, A4, B4, C5:2",
          caption: tx("Los grados de Do mayor.", "The degrees of C major."),
          labels: ["I", "II", "III", "IV", "V", "VI", "VII", "I"],
        },
      ],
    },
    {
      id: "scales.signatures",
      title: tx("Armaduras y círculo de quintas", "Key signatures and the circle of fifths"),
      body: tx(
        md`
          Los sostenidos se añaden siempre en el mismo orden, **Fa Do Sol Re La Mi Si**, y los
          bemoles en el contrario, **Si Mi La Re Sol Do Fa**. Para saber la tonalidad mayor de
          una armadura:

          - Con sostenidos, la tónica está un semitono por encima del último: con Fa♯ Do♯ Sol♯,
            La mayor.
          - Con bemoles, la tónica es el penúltimo: con Si♭ Mi♭ La♭, Mi♭ mayor. Con un solo bemol,
            Fa mayor.

          Cada tonalidad mayor comparte armadura con una menor, su **relativa**, una 3ª menor por
          debajo. Ordenadas por quintas forman el **círculo de quintas**: cada paso a la derecha
          añade un sostenido (o quita un bemol).

          | Armadura | Mayor | Menor |
          | --- | --- | --- |
          | sin alteraciones | Do | La |
          | 1♯ · 2♯ · 3♯ | Sol · Re · La | Mi · Si · Fa♯ |
          | 4♯ · 5♯ · 6♯ · 7♯ | Mi · Si · Fa♯ · Do♯ | Do♯ · Sol♯ · Re♯ · La♯ |
          | 1♭ · 2♭ · 3♭ | Fa · Si♭ · Mi♭ | Re · Sol · Do |
          | 4♭ · 5♭ · 6♭ · 7♭ | La♭ · Re♭ · Sol♭ · Do♭ | Fa · Si♭ · Mi♭ · La♭ |

          Las tonalidades cercanas en el círculo se parecen (difieren en una alteración); las
          lejanas casi no comparten notas. Por eso las modulaciones suelen ir a una quinta.
        `,
        md`
          Sharps are always added in the same order, **F C G D A E B**, and flats in the
          opposite one, **B E A D G C F**. To find a signature's major key:

          - With sharps, the tonic is a half step above the last one: with F♯ C♯ G♯, A major.
          - With flats, the tonic is the second-to-last: with B♭ E♭ A♭, E♭ major. With a single
            flat, F major.

          Each major key shares its signature with a minor one, its **relative**, a minor 3rd
          below. Ordered by fifths they form the **circle of fifths**: each step to the right
          adds a sharp (or takes away a flat).

          | Signature | Major | Minor |
          | --- | --- | --- |
          | none | C | A |
          | 1♯ · 2♯ · 3♯ | G · D · A | E · B · F♯ |
          | 4♯ · 5♯ · 6♯ · 7♯ | E · B · F♯ · C♯ | C♯ · G♯ · D♯ · A♯ |
          | 1♭ · 2♭ · 3♭ | F · B♭ · E♭ | D · G · C |
          | 4♭ · 5♭ · 6♭ · 7♭ | A♭ · D♭ · G♭ · C♭ | F · B♭ · E♭ · A♭ |

          Keys close on the circle are alike (they differ by one accidental); distant ones share
          hardly any notes. That is why modulations tend to go a fifth away.
        `,
      ),
    },
    {
      id: "scales.relative",
      title: tx("Relativas, homónimas y vecinas", "Relative, parallel and related keys"),
      body: tx(
        md`
          - Dos tonalidades **relativas** tienen la misma armadura y distinta tónica: Do mayor y
            La menor. La relativa menor está en el sexto grado de la mayor (una 3ª menor por
            debajo de su tónica).
          - Dos tonalidades **homónimas** (o paralelas) tienen la misma tónica y distinto modo:
            Do mayor y Do menor. De la homónima menor se toman prestados acordes (ver
            [Intercambio modal](#chromatic.mixture)).
          - Las **tonalidades vecinas** (o próximas) de una tonalidad son las que difieren de ella
            en una alteración como mucho: su relativa, las de una quinta arriba y abajo, y las
            relativas de estas. De Do mayor: Sol mayor, Fa mayor, La menor, Mi menor y Re menor.
            Son los destinos más comunes de una modulación, porque sus acordes de tónica son
            acordes de la tonalidad de partida.
        `,
        md`
          - Two **relative** keys have the same signature and different tonics: C major and A
            minor. The relative minor is on the major key's sixth degree (a minor 3rd below its
            tonic).
          - Two **parallel** keys have the same tonic and different modes: C major and C minor.
            Chords are borrowed from the parallel minor (see [Modal mixture](#chromatic.mixture)).
          - A key's **closely related keys** differ from it by one accidental at most: its
            relative, the keys a fifth above and below, and their relatives. For C major: G
            major, F major, A minor, E minor and D minor. They are the most common goals of a
            modulation, because their tonic chords are chords of the starting key.
        `,
      ),
    },
    {
      id: "scales.fingering",
      title: tx("La digitación de las escalas", "Scale fingering"),
      body: tx(
        md`
          Los dedos se numeran del **1 (pulgar) al 5 (meñique)** en las dos manos. Una escala no
          cabe en cinco dedos, así que se toca en grupos que se enlazan **pasando el pulgar por
          debajo** de la mano al subir (mano derecha) o **cruzando el 3 o el 4 por encima** del
          pulgar al bajar. La pestaña Escalas de cada canción las escribe con la digitación de
          Hanon (*El pianista virtuoso*, n.º 39): la mano derecha encima de las notas y la
          izquierda debajo.

          Las reglas que sigue:

          - **El pulgar nunca toca una tecla negra**: los pasos del pulgar caen en teclas blancas,
            justo después de una negra cuando se puede.
          - Los grupos son de **1-2-3** y **1-2-3-4**. En Do mayor la mano derecha toca 1 2 3 | 1 2
            3 4 5, y la izquierda 5 4 3 2 1 | 3 2 1.
          - Las escalas que empiezan en tecla negra no empiezan con el pulgar: la mano derecha
            empieza con el **2** (Si♭, Mi♭, La♭, Re♭ y Sol♭ mayor) y el 4 cae en el Si♭ en casi
            todas las de bemoles.
          - En Do, Sol, Re, La y Mi mayor las dos manos tocan con el **3** a la vez la tercera y la
            sexta nota, lo que ayuda a tocarlas juntas.

          Hanon pide tocarlas a ♩ = 60 en semicorcheas y subir poco a poco hasta ♩ = 120, legato y
          con las manos a una octava.
        `,
        md`
          Fingers are numbered **1 (thumb) to 5 (little finger)** on both hands. A scale does not
          fit under five fingers, so it is played in groups linked by **passing the thumb under**
          the hand going up (right hand) or **crossing 3 or 4 over** the thumb coming down. Each
          song's Scales tab writes them with Hanon's fingering (*The Virtuoso Pianist*, No. 39):
          the right hand over the notes and the left hand under them.

          The rules it follows:

          - **The thumb never plays a black key**: thumb passes fall on white keys, right after a
            black one where possible.
          - The groups are **1-2-3** and **1-2-3-4**. In C major the right hand plays 1 2 3 | 1 2
            3 4 5, and the left 5 4 3 2 1 | 3 2 1.
          - Scales starting on a black key do not start with the thumb: the right hand starts with
            **2** (B♭, E♭, A♭, D♭ and G♭ major), and 4 falls on B♭ in nearly all the flat keys.
          - In C, G, D, A and E major both hands play the third and sixth notes with **3** at the
            same time, which helps playing them hands together.

          Hanon asks for them at ♩ = 60 in sixteenths, rising little by little to ♩ = 120,
          legato and with the hands an octave apart.
        `,
      ),
      scales: true,
    },
  ],
  questions: [
    {
      topic: "scales.major",
      prompt: tx(
        "¿Qué patrón de tonos (T) y semitonos (S) tiene la escala mayor?",
        "What pattern of whole (W) and half (H) steps does the major scale have?",
      ),
      options: [
        tx("T T S T T T S", "W W H W W W H"),
        tx("T S T T S T T", "W H W W H W W"),
        tx("T T T S T T S", "W W W H W W H"),
        tx("S T T T S T T", "H W W W H W W"),
      ],
      explanation: tx(
        "Do Re Mi (tonos), Mi–Fa (semitono), Fa Sol La Si (tonos), Si–Do (semitono).",
        "C D E (whole steps), E–F (half step), F G A B (whole steps), B–C (half step).",
      ),
    },
    {
      topic: "scales.minor",
      prompt: tx(
        "¿Qué diferencia a la menor armónica de la natural?",
        "What sets the harmonic minor apart from the natural minor?",
      ),
      options: [
        tx("La séptima elevada: la sensible", "The raised seventh: the leading tone"),
        tx("La sexta y la séptima elevadas", "The raised sixth and seventh"),
        tx("La tercera elevada", "The raised third"),
        tx("La quinta rebajada", "The lowered fifth"),
      ],
      explanation: tx(
        "Con la séptima elevada (Sol♯ en La menor) el V es mayor y lleva a la tónica. La melódica eleva también la sexta al subir.",
        "With the raised seventh (G♯ in A minor) V is major and leads to the tonic. The melodic minor also raises the sixth going up.",
      ),
    },
    {
      topic: "scales.minor",
      prompt: tx(
        "¿Qué intervalo hay entre el sexto y el séptimo grado de la menor armónica?",
        "What interval lies between the sixth and seventh degrees of the harmonic minor?",
      ),
      options: [
        tx("Una 2ª aumentada", "An augmented 2nd"),
        tx("Una 2ª mayor", "A major 2nd"),
        tx("Una 2ª menor", "A minor 2nd"),
        tx("Una 3ª menor", "A minor 3rd"),
      ],
      explanation: tx(
        "Fa–Sol♯ en La menor: tres semitonos escritos como segunda. La menor melódica la evita elevando también la sexta.",
        "F–G♯ in A minor: three half steps written as a second. The melodic minor avoids it by raising the sixth too.",
      ),
    },
    {
      topic: "scales.signatures",
      prompt: tx(
        "¿En qué orden se añaden los sostenidos a la armadura?",
        "In what order are sharps added to a key signature?",
      ),
      options: [
        tx("Fa Do Sol Re La Mi Si", "F C G D A E B"),
        tx("Si Mi La Re Sol Do Fa", "B E A D G C F"),
        tx("Do Sol Re La Mi Si Fa", "C G D A E B F"),
        tx("Fa Sol La Si Do Re Mi", "F G A B C D E"),
      ],
      explanation: tx(
        "Por quintas desde Fa. Los bemoles van al revés: Si Mi La Re Sol Do Fa.",
        "By fifths from F. Flats go the other way round: B E A D G C F.",
      ),
    },
    {
      topic: "scales.relative",
      prompt: tx("¿Qué son dos tonalidades homónimas?", "What are two parallel keys?"),
      options: [
        tx(
          "Las de la misma tónica y distinto modo, como Do mayor y Do menor",
          "Those with the same tonic and different modes, as C major and C minor",
        ),
        tx(
          "Las de la misma armadura, como Do mayor y La menor",
          "Those with the same signature, as C major and A minor",
        ),
        tx("Las que están a una quinta", "Those a fifth apart"),
        tx("Las enarmónicas, como Fa♯ y Sol♭ mayor", "Enharmonic ones, as F♯ and G♭ major"),
      ],
      explanation: tx(
        "Las de la misma armadura son relativas. Las homónimas comparten tónica, y de la menor se toman prestados acordes.",
        "Those with the same signature are relative. Parallel keys share a tonic, and chords are borrowed from the minor one.",
      ),
    },
    {
      topic: "scales.fingering",
      prompt: tx(
        "En las escalas de Hanon, ¿qué dedo no toca nunca una tecla negra?",
        "In Hanon's scales, which finger never plays a black key?",
      ),
      options: [
        tx("El pulgar (1)", "The thumb (1)"),
        tx("El meñique (5)", "The little finger (5)"),
        tx("El 4", "Finger 4"),
        tx("El 2", "Finger 2"),
      ],
      explanation: tx(
        "El pulgar es corto y pasa por debajo de la mano: sobre una tecla negra obligaría a girar la muñeca.",
        "The thumb is short and passes under the hand: on a black key it would force the wrist to turn.",
      ),
    },
    {
      topic: "scales.fingering",
      prompt: tx(
        "¿Con qué dedo empieza la mano derecha la escala de Mi♭ mayor según Hanon?",
        "Which finger does the right hand start E♭ major with, in Hanon?",
      ),
      options: [
        tx("Con el 2", "Finger 2"),
        tx("Con el 1", "Finger 1"),
        tx("Con el 3", "Finger 3"),
        tx("Con el 4", "Finger 4"),
      ],
      explanation: tx(
        "Las escalas que empiezan en tecla negra no empiezan con el pulgar: 2 1 2 3 4 1 2 3.",
        "Scales starting on a black key do not start with the thumb: 2 1 2 3 4 1 2 3.",
      ),
    },
  ],
};
