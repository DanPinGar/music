use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use segno_domain::{
    Cadence, CadenceKind, HarmonicFunction, HarmonyAnalysis, HarmonyChord, HarmonySection,
    HarmonySource, Modulation, ModulationKind, NonChordTone, NonChordToneKind, SavedHarmony,
    VideoId, VoiceLeading, VoiceLeadingKind,
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

use crate::{ApiError, AppState, Problem};

/// A song's harmonic analysis, written by hand from its score and published analyses (the app
/// does not compute it). Bars and beats are the score's.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct HarmonyDto {
    /// What the piece is and how its harmony works, in Markdown.
    pub summary: String,
    /// The time signature, like "4/4" or "9/8"; null when it changes or is not given.
    pub time_signature: Option<String>,
    /// Where the analysis comes from: the score, published analyses (at most 30).
    pub sources: Vec<HarmonySourceDto>,
    /// The sections in the order of the score.
    pub sections: Vec<HarmonySectionDto>,
    /// When it was last saved; set by the core and ignored when sent.
    #[schema(read_only)]
    pub updated_at: Option<DateTime<Utc>>,
}

/// A score or a published analysis the analysis follows.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct HarmonySourceDto {
    pub title: String,
    /// A web address (http or https).
    pub url: Option<String>,
}

/// A part of the piece (a section of its form or a phrase) in one main key.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct HarmonySectionDto {
    /// Its name: "A", "Exposición", "Coda"…
    pub label: String,
    /// The first bar it covers (0 is an upbeat); it may be the bar the previous section ends in,
    /// or bar 1 again for a new movement.
    pub first_bar: u32,
    /// The last bar it covers.
    pub last_bar: u32,
    /// Its key, like "Eb major" or "F# minor"; modulations inside it change the key from their
    /// place on.
    pub key: String,
    /// The page of the score it starts on, counting from 1.
    pub page: Option<u32>,
    /// What happens in it, in Markdown.
    pub summary: Option<String>,
    /// Its chords, in order.
    pub chords: Vec<HarmonyChordDto>,
    pub cadences: Vec<CadenceDto>,
    pub modulations: Vec<ModulationDto>,
    pub non_chord_tones: Vec<NonChordToneDto>,
    pub voice_leading: Vec<VoiceLeadingDto>,
}

/// A chord, from where it starts.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct HarmonyChordDto {
    pub bar: u32,
    /// Where in the bar, counting its beats from 1 (2.5: halfway through the second beat).
    pub beat: f64,
    /// Its symbol, like "G7/B", "Ebmaj7" or "F#m7b5" ("b" and "#" stand for ♭ and ♯).
    pub symbol: String,
    /// Its Roman numeral in the key, like "V65/V", "viio7", "bVI", "N6", "Ger65" or "Cad64".
    pub numeral: Option<String>,
    pub function: Option<HarmonicFunctionDto>,
    /// The key the numeral is read in, when it is not the one in force there.
    pub key: Option<String>,
    /// Why it matters, in Markdown.
    pub note: Option<String>,
}

/// What a chord does in the key.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum HarmonicFunctionDto {
    Tonic,
    Subdominant,
    Dominant,
}

/// The end of a phrase.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct CadenceDto {
    pub bar: u32,
    pub beat: Option<f64>,
    pub kind: CadenceKindDto,
    pub note: Option<String>,
}

/// Perfect authentic (V–I in root position, tonic on top), imperfect authentic, half (on V),
/// plagal (IV–I), deceptive (V–vi) or Phrygian (iv6–V in minor).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum CadenceKindDto {
    PerfectAuthentic,
    ImperfectAuthentic,
    Half,
    Plagal,
    Deceptive,
    Phrygian,
}

/// A change of key, placed on the first chord in the new key.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct ModulationDto {
    pub bar: u32,
    pub beat: Option<f64>,
    /// The new key, written like a section's.
    pub to: String,
    pub kind: ModulationKindDto,
    /// The chord read in both keys, like "vi = ii".
    pub pivot: Option<String>,
    pub note: Option<String>,
}

/// Through a pivot chord, direct, chromatic, enharmonic or sequential.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ModulationKindDto {
    Pivot,
    Direct,
    Chromatic,
    Enharmonic,
    Sequential,
}

/// A note outside the chord it sounds against.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct NonChordToneDto {
    pub bar: u32,
    pub beat: Option<f64>,
    pub kind: NonChordToneKindDto,
    /// The note, like "F#" or "Bb".
    pub pitch: Option<String>,
    /// The voice or hand it is in.
    pub voice: Option<String>,
    pub note: Option<String>,
}

/// Passing tone, neighbour, suspension (resolved down), retardation (resolved up),
/// appoggiatura, escape tone, anticipation, pedal or changing tones.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum NonChordToneKindDto {
    Passing,
    Neighbor,
    Suspension,
    Retardation,
    Appoggiatura,
    Escape,
    Anticipation,
    Pedal,
    Changing,
}

/// Something about how the voices move.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct VoiceLeadingDto {
    pub bar: u32,
    pub beat: Option<f64>,
    pub kind: VoiceLeadingKindDto,
    pub note: String,
}

/// Parallel fifths or octaves, direct (hidden) fifths or octaves, how the leading tone or a
/// seventh resolves, or anything else.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum VoiceLeadingKindDto {
    ParallelFifths,
    ParallelOctaves,
    DirectFifths,
    LeadingTone,
    Seventh,
    Other,
}

/// Converts a DTO enum and its domain twin both ways, variant by variant.
macro_rules! mirror {
    ($dto:ident, $domain:ident, [$($variant:ident),+ $(,)?]) => {
        impl From<$domain> for $dto {
            fn from(value: $domain) -> Self {
                match value {
                    $($domain::$variant => Self::$variant,)+
                }
            }
        }

        impl From<$dto> for $domain {
            fn from(value: $dto) -> Self {
                match value {
                    $($dto::$variant => Self::$variant,)+
                }
            }
        }
    };
}

mirror!(
    HarmonicFunctionDto,
    HarmonicFunction,
    [Tonic, Subdominant, Dominant]
);
mirror!(
    CadenceKindDto,
    CadenceKind,
    [
        PerfectAuthentic,
        ImperfectAuthentic,
        Half,
        Plagal,
        Deceptive,
        Phrygian
    ]
);
mirror!(
    ModulationKindDto,
    ModulationKind,
    [Pivot, Direct, Chromatic, Enharmonic, Sequential]
);
mirror!(
    NonChordToneKindDto,
    NonChordToneKind,
    [
        Passing,
        Neighbor,
        Suspension,
        Retardation,
        Appoggiatura,
        Escape,
        Anticipation,
        Pedal,
        Changing
    ]
);
mirror!(
    VoiceLeadingKindDto,
    VoiceLeadingKind,
    [
        ParallelFifths,
        ParallelOctaves,
        DirectFifths,
        LeadingTone,
        Seventh,
        Other
    ]
);

impl From<SavedHarmony> for HarmonyDto {
    fn from(saved: SavedHarmony) -> Self {
        let analysis = saved.analysis;
        Self {
            summary: analysis.summary,
            time_signature: analysis.time_signature,
            sources: analysis
                .sources
                .into_iter()
                .map(|source| HarmonySourceDto {
                    title: source.title,
                    url: source.url,
                })
                .collect(),
            sections: analysis.sections.into_iter().map(section_dto).collect(),
            updated_at: Some(saved.updated_at),
        }
    }
}

fn section_dto(section: HarmonySection) -> HarmonySectionDto {
    HarmonySectionDto {
        label: section.label,
        first_bar: section.first_bar,
        last_bar: section.last_bar,
        key: section.key,
        page: section.page,
        summary: section.summary,
        chords: section
            .chords
            .into_iter()
            .map(|chord| HarmonyChordDto {
                bar: chord.bar,
                beat: chord.beat,
                symbol: chord.symbol,
                numeral: chord.numeral,
                function: chord.function.map(Into::into),
                key: chord.key,
                note: chord.note,
            })
            .collect(),
        cadences: section
            .cadences
            .into_iter()
            .map(|cadence| CadenceDto {
                bar: cadence.bar,
                beat: cadence.beat,
                kind: cadence.kind.into(),
                note: cadence.note,
            })
            .collect(),
        modulations: section
            .modulations
            .into_iter()
            .map(|modulation| ModulationDto {
                bar: modulation.bar,
                beat: modulation.beat,
                to: modulation.to,
                kind: modulation.kind.into(),
                pivot: modulation.pivot,
                note: modulation.note,
            })
            .collect(),
        non_chord_tones: section
            .non_chord_tones
            .into_iter()
            .map(|tone| NonChordToneDto {
                bar: tone.bar,
                beat: tone.beat,
                kind: tone.kind.into(),
                pitch: tone.pitch,
                voice: tone.voice,
                note: tone.note,
            })
            .collect(),
        voice_leading: section
            .voice_leading
            .into_iter()
            .map(|remark| VoiceLeadingDto {
                bar: remark.bar,
                beat: remark.beat,
                kind: remark.kind.into(),
                note: remark.note,
            })
            .collect(),
    }
}

impl From<HarmonyDto> for HarmonyAnalysis {
    fn from(dto: HarmonyDto) -> Self {
        Self {
            summary: dto.summary,
            time_signature: dto.time_signature,
            sources: dto
                .sources
                .into_iter()
                .map(|source| HarmonySource {
                    title: source.title,
                    url: source.url,
                })
                .collect(),
            sections: dto.sections.into_iter().map(section).collect(),
        }
    }
}

fn section(dto: HarmonySectionDto) -> HarmonySection {
    HarmonySection {
        label: dto.label,
        first_bar: dto.first_bar,
        last_bar: dto.last_bar,
        key: dto.key,
        page: dto.page,
        summary: dto.summary,
        chords: dto
            .chords
            .into_iter()
            .map(|chord| HarmonyChord {
                bar: chord.bar,
                beat: chord.beat,
                symbol: chord.symbol,
                numeral: chord.numeral,
                function: chord.function.map(Into::into),
                key: chord.key,
                note: chord.note,
            })
            .collect(),
        cadences: dto
            .cadences
            .into_iter()
            .map(|cadence| Cadence {
                bar: cadence.bar,
                beat: cadence.beat,
                kind: cadence.kind.into(),
                note: cadence.note,
            })
            .collect(),
        modulations: dto
            .modulations
            .into_iter()
            .map(|modulation| Modulation {
                bar: modulation.bar,
                beat: modulation.beat,
                to: modulation.to,
                kind: modulation.kind.into(),
                pivot: modulation.pivot,
                note: modulation.note,
            })
            .collect(),
        non_chord_tones: dto
            .non_chord_tones
            .into_iter()
            .map(|tone| NonChordTone {
                bar: tone.bar,
                beat: tone.beat,
                kind: tone.kind.into(),
                pitch: tone.pitch,
                voice: tone.voice,
                note: tone.note,
            })
            .collect(),
        voice_leading: dto
            .voice_leading
            .into_iter()
            .map(|remark| VoiceLeading {
                bar: remark.bar,
                beat: remark.beat,
                kind: remark.kind.into(),
                note: remark.note,
            })
            .collect(),
    }
}

fn no_analysis(id: Uuid) -> ApiError {
    ApiError::NotFound(format!("video {id} has no harmonic analysis"))
}

/// The song's harmonic analysis.
#[utoipa::path(
    get,
    path = "/videos/{id}/harmony",
    tag = "harmony",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    responses(
        (status = 200, description = "The song's harmonic analysis", body = HarmonyDto),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video, or it has no analysis", body = Problem)
    )
)]
pub async fn get_harmony(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<HarmonyDto>, ApiError> {
    let video = state.videos.get(VideoId::from_uuid(id)).await?;
    let saved = state
        .harmonies
        .get_harmony(video.id)
        .await?
        .ok_or_else(|| no_analysis(id))?;
    Ok(Json(saved.into()))
}

/// Saves the song's harmonic analysis, in place of the one it had.
#[utoipa::path(
    put,
    path = "/videos/{id}/harmony",
    tag = "harmony",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    request_body = HarmonyDto,
    responses(
        (status = 200, description = "The analysis as saved (text trimmed, keys written the standard way)", body = HarmonyDto),
        (status = 400, description = "The analysis makes no sense (e.g. a chord outside its section, chords out of order, an unknown key)", body = Problem),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video", body = Problem)
    )
)]
pub async fn put_harmony(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(body): Json<HarmonyDto>,
) -> Result<Json<HarmonyDto>, ApiError> {
    let video = state.videos.get(VideoId::from_uuid(id)).await?;
    let analysis = HarmonyAnalysis::from(body).validated()?;
    let updated_at = state.harmonies.save_harmony(video.id, &analysis).await?;
    Ok(Json(
        SavedHarmony {
            analysis,
            updated_at,
        }
        .into(),
    ))
}

/// Removes the song's harmonic analysis.
#[utoipa::path(
    delete,
    path = "/videos/{id}/harmony",
    tag = "harmony",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    responses(
        (status = 204, description = "Removed"),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video, or it has no analysis", body = Problem)
    )
)]
pub async fn delete_harmony(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let video = state.videos.get(VideoId::from_uuid(id)).await?;
    if state.harmonies.delete_harmony(video.id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(no_analysis(id))
    }
}
