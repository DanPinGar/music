//! The harmonic analysis of a song: its sections and their keys, every chord with its symbol,
//! Roman numeral and function, and the cadences, modulations, non-chord tones and points of
//! voice leading worth knowing. It is written by hand from the song's score and published
//! analyses, never computed by the app; bars and beats are the score's.

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::{DomainError, Result, VideoId, parse_key};

/// A song's harmonic analysis.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HarmonyAnalysis {
    /// What the piece is and how its harmony works, in Markdown.
    pub summary: String,
    /// The time signature, like "4/4" or "9/8"; `None` when it changes or is not given.
    #[serde(default)]
    pub time_signature: Option<String>,
    /// Where the analysis comes from: the score, published analyses.
    #[serde(default)]
    pub sources: Vec<HarmonySource>,
    /// The sections in the order of the score.
    pub sections: Vec<HarmonySection>,
}

/// A score or a published analysis the analysis follows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HarmonySource {
    pub title: String,
    /// A web address (http or https).
    #[serde(default)]
    pub url: Option<String>,
}

/// A part of the piece (a section of its form or a phrase), from one bar to another, in one
/// main key.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HarmonySection {
    /// Its name: "A", "Exposición", "Coda"…
    pub label: String,
    /// The bars it covers, both included; bar 0 is an upbeat. A section may start in the bar
    /// the previous one ends in, and a new movement from bar 1 again.
    pub first_bar: u32,
    pub last_bar: u32,
    /// Its key, one of the 30 [`crate::KEYS`]. Modulations inside it change the key from their
    /// place on.
    pub key: String,
    /// The page of the score it starts on, counting from 1.
    #[serde(default)]
    pub page: Option<u32>,
    /// What happens in it, in Markdown.
    #[serde(default)]
    pub summary: Option<String>,
    /// Its chords, in order.
    #[serde(default)]
    pub chords: Vec<HarmonyChord>,
    #[serde(default)]
    pub cadences: Vec<Cadence>,
    #[serde(default)]
    pub modulations: Vec<Modulation>,
    #[serde(default)]
    pub non_chord_tones: Vec<NonChordTone>,
    #[serde(default)]
    pub voice_leading: Vec<VoiceLeading>,
}

/// A chord, from where it starts.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HarmonyChord {
    pub bar: u32,
    /// Where in the bar, counting its beats from 1 (2.5: halfway through the second beat).
    #[serde(default = "first_beat")]
    pub beat: f64,
    /// Its symbol, like "G7/B", "Ebmaj7" or "F#m7b5" ("b" and "#" stand for ♭ and ♯).
    pub symbol: String,
    /// Its Roman numeral in the key, like "V65/V", "viio7", "bVI", "N6", "Ger65" or "Cad64".
    #[serde(default)]
    pub numeral: Option<String>,
    #[serde(default)]
    pub function: Option<HarmonicFunction>,
    /// The key the numeral is read in, when it is not the one in force there.
    #[serde(default)]
    pub key: Option<String>,
    /// Why it matters, in Markdown.
    #[serde(default)]
    pub note: Option<String>,
}

/// What a chord does in the key.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HarmonicFunction {
    Tonic,
    /// Subdominant, or predominant.
    Subdominant,
    Dominant,
}

/// The end of a phrase.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Cadence {
    pub bar: u32,
    #[serde(default)]
    pub beat: Option<f64>,
    pub kind: CadenceKind,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CadenceKind {
    /// V–I, both in root position, with the tonic on top.
    PerfectAuthentic,
    /// V–I (or viio–I) without all of the above.
    ImperfectAuthentic,
    /// Ending on the dominant.
    Half,
    /// IV–I.
    Plagal,
    /// V to anything but I, usually vi.
    Deceptive,
    /// iv6–V in minor.
    Phrygian,
}

/// A change of key, placed on the first chord in the new key.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Modulation {
    pub bar: u32,
    #[serde(default)]
    pub beat: Option<f64>,
    /// The new key, one of the 30 [`crate::KEYS`].
    pub to: String,
    pub kind: ModulationKind,
    /// The chord read in both keys, like "vi = ii".
    #[serde(default)]
    pub pivot: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ModulationKind {
    /// Through a chord both keys share.
    Pivot,
    /// Straight into the new key, often at a new phrase.
    Direct,
    /// Through a chromatic step in a voice.
    Chromatic,
    /// Through a chord respelt (a diminished seventh, a German sixth).
    Enharmonic,
    /// A pattern repeated a step away.
    Sequential,
}

/// A note outside the chord it sounds against.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NonChordTone {
    pub bar: u32,
    #[serde(default)]
    pub beat: Option<f64>,
    pub kind: NonChordToneKind,
    /// The note, like "F#" or "Bb".
    #[serde(default)]
    pub pitch: Option<String>,
    /// The voice or hand it is in: "soprano", "bajo", "mano derecha"…
    #[serde(default)]
    pub voice: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NonChordToneKind {
    Passing,
    Neighbor,
    /// Held over and resolved down.
    Suspension,
    /// Held over and resolved up.
    Retardation,
    Appoggiatura,
    Escape,
    Anticipation,
    Pedal,
    /// Two neighbours around a chord note (cambiata).
    Changing,
}

/// Something about how the voices move.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VoiceLeading {
    pub bar: u32,
    #[serde(default)]
    pub beat: Option<f64>,
    pub kind: VoiceLeadingKind,
    pub note: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VoiceLeadingKind {
    ParallelFifths,
    ParallelOctaves,
    /// Hidden (direct) fifths or octaves.
    DirectFifths,
    /// How the leading tone resolves.
    LeadingTone,
    /// How a chord's seventh resolves.
    Seventh,
    Other,
}

fn first_beat() -> f64 {
    1.0
}

const MAX_SUMMARY: usize = 20_000;
const MAX_SECTION_SUMMARY: usize = 10_000;
const MAX_NOTE: usize = 4_000;
const MAX_SECTIONS: usize = 200;
const MAX_ITEMS: usize = 20_000;
const MAX_SOURCES: usize = 30;
/// The highest beat number a bar may have (32 beats).
const MAX_BEAT: f64 = 33.0;

fn invalid<T>(what: impl Into<String>) -> Result<T> {
    Err(DomainError::Invalid(what.into()))
}

/// Trims `text` and checks it is between 1 and `max` characters.
fn required(text: String, what: &str, max: usize) -> Result<String> {
    let text = text.trim().to_owned();
    if text.is_empty() {
        return invalid(format!("{what} cannot be empty"));
    }
    if text.chars().count() > max {
        return invalid(format!("{what} is longer than {max} characters"));
    }
    Ok(text)
}

/// Trims `text`, empty meaning none, and checks it is at most `max` characters.
fn optional(text: Option<String>, what: &str, max: usize) -> Result<Option<String>> {
    match text.map(|text| text.trim().to_owned()) {
        Some(text) if text.is_empty() => Ok(None),
        Some(text) => required(text, what, max).map(Some),
        None => Ok(None),
    }
}

fn key(text: &str, what: &str) -> Result<String> {
    parse_key(text)
        .map(str::to_owned)
        .map_err(|_| DomainError::Invalid(format!("{what}: \"{text}\" is not a key")))
}

/// Checks that a place lies inside its section and on a beat of the bar.
fn place(section: &HarmonySection, bar: u32, beat: Option<f64>, what: &str) -> Result<()> {
    if !(section.first_bar..=section.last_bar).contains(&bar) {
        return invalid(format!(
            "{what} in bar {bar} lies outside section \"{}\" (bars {}–{})",
            section.label, section.first_bar, section.last_bar
        ));
    }
    if let Some(beat) = beat
        && !(beat.is_finite() && (1.0..MAX_BEAT).contains(&beat))
    {
        return invalid(format!("{what} in bar {bar}: beats count from 1 to 32"));
    }
    Ok(())
}

impl HarmonyAnalysis {
    /// The analysis with its text trimmed and its keys written the standard way, or
    /// [`DomainError::Invalid`] saying what does not make sense.
    pub fn validated(self) -> Result<Self> {
        let summary = required(self.summary, "the summary", MAX_SUMMARY)?;
        let time_signature = optional(self.time_signature, "the time signature", 16)?;
        if self.sources.len() > MAX_SOURCES {
            return invalid(format!("an analysis cites at most {MAX_SOURCES} sources"));
        }
        let sources = self
            .sources
            .into_iter()
            .map(|source| {
                let title = required(source.title, "a source's title", 300)?;
                let url = optional(source.url, "a source's address", 2000)?;
                if let Some(url) = &url
                    && !(url.starts_with("https://") || url.starts_with("http://"))
                {
                    return invalid("a source's address must be a web address (http or https)");
                }
                Ok(HarmonySource { title, url })
            })
            .collect::<Result<Vec<_>>>()?;
        if self.sections.is_empty() || self.sections.len() > MAX_SECTIONS {
            return invalid(format!(
                "an analysis has between 1 and {MAX_SECTIONS} sections"
            ));
        }
        let items: usize = self
            .sections
            .iter()
            .map(|section| {
                section.chords.len()
                    + section.cadences.len()
                    + section.modulations.len()
                    + section.non_chord_tones.len()
                    + section.voice_leading.len()
            })
            .sum();
        if items > MAX_ITEMS {
            return invalid(format!(
                "an analysis has at most {MAX_ITEMS} chords and remarks"
            ));
        }
        // Sections go in the order of the score; bars may start again (a fugue after its prelude).
        let sections = self
            .sections
            .into_iter()
            .map(HarmonySection::validated)
            .collect::<Result<Vec<_>>>()?;
        Ok(Self {
            summary,
            time_signature,
            sources,
            sections,
        })
    }
}

impl HarmonySection {
    fn validated(self) -> Result<Self> {
        let label = required(self.label, "a section's name", 80)?;
        if self.first_bar > self.last_bar {
            return invalid(format!(
                "section \"{label}\" ends (bar {}) before it starts (bar {})",
                self.last_bar, self.first_bar
            ));
        }
        let section_key = key(&self.key, &format!("section \"{label}\""))?;
        if self.page == Some(0) {
            return invalid("score pages count from 1");
        }
        let summary = optional(self.summary, "a section's summary", MAX_SECTION_SUMMARY)?;
        let mut section = Self {
            label,
            key: section_key,
            summary,
            chords: Vec::new(),
            cadences: Vec::new(),
            modulations: Vec::new(),
            non_chord_tones: Vec::new(),
            voice_leading: Vec::new(),
            ..self
        };

        let mut chords: Vec<HarmonyChord> = Vec::with_capacity(self.chords.len());
        for chord in self.chords {
            place(&section, chord.bar, Some(chord.beat), "a chord")?;
            if let Some(previous) = chords.last()
                && (chord.bar, chord.beat) <= (previous.bar, previous.beat)
            {
                return invalid(format!(
                    "the chord in bar {} beat {} is not after the one before it: chords go in order",
                    chord.bar, chord.beat
                ));
            }
            chords.push(HarmonyChord {
                symbol: required(chord.symbol, "a chord's symbol", 24)?,
                numeral: optional(chord.numeral, "a chord's numeral", 32)?,
                key: chord
                    .key
                    .map(|text| key(&text, &format!("the chord in bar {}", chord.bar)))
                    .transpose()?,
                note: optional(chord.note, "a chord's note", MAX_NOTE)?,
                ..chord
            });
        }
        let cadences = self
            .cadences
            .into_iter()
            .map(|cadence| {
                place(&section, cadence.bar, cadence.beat, "a cadence")?;
                Ok(Cadence {
                    note: optional(cadence.note, "a cadence's note", MAX_NOTE)?,
                    ..cadence
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let modulations = self
            .modulations
            .into_iter()
            .map(|modulation| {
                place(&section, modulation.bar, modulation.beat, "a modulation")?;
                Ok(Modulation {
                    to: key(
                        &modulation.to,
                        &format!("the modulation in bar {}", modulation.bar),
                    )?,
                    pivot: optional(modulation.pivot, "a modulation's pivot chord", 80)?,
                    note: optional(modulation.note, "a modulation's note", MAX_NOTE)?,
                    ..modulation
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let non_chord_tones = self
            .non_chord_tones
            .into_iter()
            .map(|tone| {
                place(&section, tone.bar, tone.beat, "a non-chord tone")?;
                Ok(NonChordTone {
                    pitch: optional(tone.pitch, "a non-chord tone's note", 8)?,
                    voice: optional(tone.voice, "a non-chord tone's voice", 40)?,
                    note: optional(tone.note, "a non-chord tone's note", MAX_NOTE)?,
                    ..tone
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let voice_leading = self
            .voice_leading
            .into_iter()
            .map(|remark| {
                place(&section, remark.bar, remark.beat, "a voice-leading remark")?;
                Ok(VoiceLeading {
                    note: required(remark.note, "a voice-leading remark", MAX_NOTE)?,
                    ..remark
                })
            })
            .collect::<Result<Vec<_>>>()?;

        section.chords = chords;
        section.cadences = cadences;
        section.modulations = modulations;
        section.non_chord_tones = non_chord_tones;
        section.voice_leading = voice_leading;
        Ok(section)
    }
}

/// An analysis as saved, with when.
#[derive(Debug, Clone, PartialEq)]
pub struct SavedHarmony {
    pub analysis: HarmonyAnalysis,
    pub updated_at: DateTime<Utc>,
}

/// Port: persistence of each song's harmonic analysis.
#[async_trait]
pub trait HarmonyRepository: Send + Sync {
    /// The video's analysis, or `None` if it has none.
    async fn get_harmony(&self, video: VideoId) -> Result<Option<SavedHarmony>>;

    /// Saves (or replaces) the video's analysis, returning when.
    async fn save_harmony(
        &self,
        video: VideoId,
        analysis: &HarmonyAnalysis,
    ) -> Result<DateTime<Utc>>;

    /// Removes the video's analysis; `false` if it had none.
    async fn delete_harmony(&self, video: VideoId) -> Result<bool>;

    /// The videos that have an analysis.
    async fn analysed_videos(&self) -> Result<Vec<VideoId>>;

    /// Whether one video has a saved harmonic analysis.
    async fn has_harmony(&self, video: VideoId) -> Result<bool>;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chord(bar: u32, beat: f64, symbol: &str, numeral: &str) -> HarmonyChord {
        HarmonyChord {
            bar,
            beat,
            symbol: symbol.into(),
            numeral: Some(numeral.into()),
            function: None,
            key: None,
            note: None,
        }
    }

    fn section(label: &str, first_bar: u32, last_bar: u32, key: &str) -> HarmonySection {
        HarmonySection {
            label: label.into(),
            first_bar,
            last_bar,
            key: key.into(),
            page: Some(1),
            summary: None,
            chords: Vec::new(),
            cadences: Vec::new(),
            modulations: Vec::new(),
            non_chord_tones: Vec::new(),
            voice_leading: Vec::new(),
        }
    }

    fn analysis() -> HarmonyAnalysis {
        let mut a = section("A", 0, 8, "a minor");
        a.chords = vec![
            chord(0, 3.0, "Am", "i"),
            chord(1, 1.0, "E7", "V7"),
            chord(1, 3.0, "Am", "i"),
            chord(8, 1.0, "E", "V"),
        ];
        a.cadences = vec![Cadence {
            bar: 8,
            beat: None,
            kind: CadenceKind::Half,
            note: Some("  Abre la frase.  ".into()),
        }];
        let mut b = section("B", 8, 16, "C major");
        b.chords = vec![chord(9, 1.0, "C", "I"), chord(12, 1.0, "G7", "V7")];
        b.modulations = vec![Modulation {
            bar: 9,
            beat: None,
            to: "c MAJOR".into(),
            kind: ModulationKind::Pivot,
            pivot: Some("III = I".into()),
            note: Some("".into()),
        }];
        b.non_chord_tones = vec![NonChordTone {
            bar: 12,
            beat: Some(2.0),
            kind: NonChordToneKind::Suspension,
            pitch: Some("C".into()),
            voice: Some("soprano".into()),
            note: None,
        }];
        b.voice_leading = vec![VoiceLeading {
            bar: 12,
            beat: None,
            kind: VoiceLeadingKind::LeadingTone,
            note: "B resolves up to C.".into(),
        }];
        HarmonyAnalysis {
            summary: " A rondo. ".into(),
            time_signature: Some("3/8".into()),
            sources: vec![HarmonySource {
                title: "Score".into(),
                url: Some("https://example.org/score.pdf".into()),
            }],
            sections: vec![a, b],
        }
    }

    #[test]
    fn an_analysis_is_tidied_up() {
        let tidy = analysis().validated().unwrap();
        assert_eq!(tidy.summary, "A rondo.");
        assert_eq!(tidy.sections[0].key, "A minor");
        assert_eq!(
            tidy.sections[0].cadences[0].note.as_deref(),
            Some("Abre la frase.")
        );
        assert_eq!(tidy.sections[1].modulations[0].to, "C major");
        assert_eq!(tidy.sections[1].modulations[0].note, None);
        assert_eq!(tidy.sections[1].chords.len(), 2);
    }

    #[test]
    fn documents_without_the_optional_parts_load() {
        let json = r#"{"summary": "Short.", "sections": [{"label": "A", "first_bar": 1,
            "last_bar": 4, "key": "G major", "chords": [{"bar": 1, "symbol": "G"}]}]}"#;
        let analysis: HarmonyAnalysis = serde_json::from_str(json).unwrap();
        let analysis = analysis.validated().unwrap();
        assert_eq!(analysis.sections[0].chords[0].beat, 1.0);
        assert!(analysis.sources.is_empty());
        let back = serde_json::to_value(&analysis).unwrap();
        assert_eq!(
            back["sections"][0]["chords"][0]["numeral"],
            serde_json::Value::Null
        );
    }

    #[test]
    fn nonsense_is_rejected() {
        let cases: Vec<fn(&mut HarmonyAnalysis)> = vec![
            |a| a.summary = "  ".into(),
            |a| a.sections.clear(),
            |a| a.sections[0].key = "H major".into(),
            |a| a.sections[0].last_bar = 0,
            |a| a.sections[1].first_bar = 17,
            |a| a.sections[0].page = Some(0),
            |a| a.sections[0].chords[1].bar = 9,
            |a| a.sections[0].chords[2].beat = 1.0,
            |a| a.sections[0].chords[0].beat = 0.5,
            |a| a.sections[0].chords[0].symbol = String::new(),
            |a| a.sections[0].chords[0].key = Some("major".into()),
            |a| a.sections[0].cadences[0].bar = 20,
            |a| a.sections[1].modulations[0].to = "C dorian".into(),
            |a| a.sections[1].non_chord_tones[0].beat = Some(f64::NAN),
            |a| a.sections[1].voice_leading[0].note = " ".into(),
            |a| a.sources[0].url = Some("file:///C:/score.pdf".into()),
        ];
        for (index, spoil) in cases.into_iter().enumerate() {
            let mut spoilt = analysis();
            spoil(&mut spoilt);
            assert!(
                matches!(spoilt.validated(), Err(DomainError::Invalid(_))),
                "case {index}"
            );
        }
    }

    #[test]
    fn enums_are_written_in_snake_case() {
        let json = serde_json::to_value(CadenceKind::PerfectAuthentic).unwrap();
        assert_eq!(json, "perfect_authentic");
        let json = serde_json::to_value(VoiceLeadingKind::ParallelFifths).unwrap();
        assert_eq!(json, "parallel_fifths");
        let json = serde_json::to_value(HarmonicFunction::Subdominant).unwrap();
        assert_eq!(json, "subdominant");
    }
}
