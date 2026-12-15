//! Standard MIDI files from a video's notes (and the pedals heard): one track per hand, at 120
//! beats per minute so a beat is half a second whatever the music's tempo (the notes keep their
//! real times).
//!
//! The format is small enough to write directly: a header chunk, then one chunk per track of
//! events separated by variable-length delta times. The engine writes the same files
//! (`segno_engine.midi`).
//!
//! The computer's MIDI inputs are in [`input`].

pub mod input;

pub use input::{Deliver, MidiEvent, MidiInputs, MidiPorts, Port, SystemPorts};
use segno_domain::{Hand, Note, Pedal, PedalKind};

pub const TICKS_PER_BEAT: u16 = 960;
const SECONDS_PER_BEAT: f64 = 0.5;
/// For notes whose velocity is unknown.
const VELOCITY: u8 = 80;

/// What comes first at the same tick: notes end (a repeated note), pedals rise, notes start,
/// pedals go down (a pedal changed just after the note it is to hold, as a pianist does).
const NOTE_OFF: u8 = 0;
const PEDAL_UP: u8 = 1;
const NOTE_ON: u8 = 2;
const PEDAL_DOWN: u8 = 3;

/// The notes as a type 1 MIDI file: a tempo track, then the right hand on channel 1, the left
/// on channel 2 and the notes of no hand on channel 1, each in a track of its own. The first
/// track of each channel holds the pedals (controllers 64 and 67).
pub fn smf_bytes(notes: &[Note], pedals: &[Pedal]) -> Vec<u8> {
    let tempo = (SECONDS_PER_BEAT * 1_000_000.0).round() as u32;
    let mut tracks = vec![track(&[(
        0,
        vec![
            0xFF,
            0x51,
            0x03,
            (tempo >> 16) as u8,
            (tempo >> 8) as u8,
            tempo as u8,
        ],
    )])];
    let mut pedalled = [false; 2];
    for (name, channel, hand) in [
        ("Right hand", 0u8, Some(Hand::Right)),
        ("Left hand", 1, Some(Hand::Left)),
        ("Piano", 0, None),
    ] {
        let part: Vec<&Note> = notes.iter().filter(|note| note.hand == hand).collect();
        if !part.is_empty() {
            let held = if pedalled[usize::from(channel)] {
                &[]
            } else {
                pedals
            };
            pedalled[usize::from(channel)] = true;
            tracks.push(track(&events(name, channel, &part, held)));
        }
    }
    if !pedals.is_empty() && pedalled == [false; 2] {
        tracks.push(track(&events("Piano", 0, &[], pedals)));
    }

    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"MThd");
    bytes.extend_from_slice(&6u32.to_be_bytes());
    bytes.extend_from_slice(&1u16.to_be_bytes());
    bytes.extend_from_slice(&(tracks.len() as u16).to_be_bytes());
    bytes.extend_from_slice(&TICKS_PER_BEAT.to_be_bytes());
    for track in tracks {
        bytes.extend_from_slice(&track);
    }
    bytes
}

/// The track's events by tick: its name, then the notes on and off and the pedals.
fn events(name: &str, channel: u8, notes: &[&Note], pedals: &[Pedal]) -> Vec<(u64, Vec<u8>)> {
    // (tick, order, pitch or controller, message).
    let mut timed: Vec<(u64, u8, u8, Vec<u8>)> =
        Vec::with_capacity(2 * (notes.len() + pedals.len()));
    for note in notes {
        let (start, end) = (ticks(note.onset), ticks(note.offset));
        let velocity = note.velocity.unwrap_or(VELOCITY).clamp(1, 127);
        let pitch = note.pitch.min(127);
        timed.push((start, NOTE_ON, pitch, vec![0x90 | channel, pitch, velocity]));
        timed.push((
            end.max(start.saturating_add(1)),
            NOTE_OFF,
            pitch,
            vec![0x80 | channel, pitch, 0],
        ));
    }
    for pedal in pedals {
        let (start, end) = (ticks(pedal.onset), ticks(pedal.offset));
        let controller = match pedal.pedal {
            PedalKind::Sustain => 64,
            PedalKind::Soft => 67,
        };
        let message = |value: u8| vec![0xB0 | channel, controller, value];
        timed.push((start, PEDAL_DOWN, controller, message(127)));
        timed.push((
            end.max(start.saturating_add(1)),
            PEDAL_UP,
            controller,
            message(0),
        ));
    }
    timed.sort_by_key(|&(tick, order, key, _)| (tick, order, key));
    let mut title = vec![0xFF, 0x03];
    title.extend(variable(name.len() as u64));
    title.extend_from_slice(name.as_bytes());
    std::iter::once((0, title))
        .chain(
            timed
                .into_iter()
                .map(|(tick, _, _, message)| (tick, message)),
        )
        .collect()
}

fn track(events: &[(u64, Vec<u8>)]) -> Vec<u8> {
    let mut body = Vec::new();
    let mut now = 0;
    for (tick, message) in events {
        body.extend(variable(tick.saturating_sub(now)));
        body.extend_from_slice(message);
        now = *tick;
    }
    body.extend_from_slice(&[0x00, 0xFF, 0x2F, 0x00]); // end of track
    let mut chunk = Vec::with_capacity(8 + body.len());
    chunk.extend_from_slice(b"MTrk");
    chunk.extend_from_slice(&(body.len() as u32).to_be_bytes());
    chunk.extend(body);
    chunk
}

/// A MIDI variable-length quantity: 7 bits per byte, the last byte without the top bit.
fn variable(mut value: u64) -> Vec<u8> {
    let mut groups = vec![(value & 0x7F) as u8];
    value >>= 7;
    while value > 0 {
        groups.push(0x80 | (value & 0x7F) as u8);
        value >>= 7;
    }
    groups.reverse();
    groups
}

fn ticks(seconds: f64) -> u64 {
    if !seconds.is_finite() || seconds <= 0.0 {
        return 0;
    }
    let scaled = (seconds / SECONDS_PER_BEAT * f64::from(TICKS_PER_BEAT)).round();
    if !scaled.is_finite() || scaled <= 0.0 {
        return 0;
    }
    scaled as u64
}

#[cfg(test)]
mod tests {
    use segno_domain::NoteSource;

    use super::*;

    fn note(pitch: u8, onset: f64, offset: f64, hand: Option<Hand>) -> Note {
        Note {
            id: format!("n_{pitch}"),
            pitch,
            onset,
            offset,
            velocity: None,
            hand,
            track: None,
            confidence: 1.0,
            sources: vec![NoteSource::Vision],
        }
    }

    #[test]
    fn variable_lengths_follow_the_standard() {
        assert_eq!(variable(0), [0x00]);
        assert_eq!(variable(0x40), [0x40]);
        assert_eq!(variable(0x80), [0x81, 0x00]);
        assert_eq!(variable(0x3FFF), [0xFF, 0x7F]);
        assert_eq!(variable(0x0FFF_FFFF), [0xFF, 0xFF, 0xFF, 0x7F]);
    }

    #[test]
    fn writes_a_track_per_hand_after_the_tempo() {
        let notes = [
            note(60, 0.5, 1.0, Some(Hand::Right)),
            note(48, 0.0, 1.0, Some(Hand::Left)),
        ];
        let bytes = smf_bytes(&notes, &[]);
        assert_eq!(&bytes[..4], b"MThd");
        // Type 1, three tracks (tempo, right, left), 960 ticks per beat.
        assert_eq!(&bytes[8..14], &[0, 1, 0, 3, 0x03, 0xC0]);
        assert_eq!(bytes.windows(4).filter(|w| w == b"MTrk").count(), 3);
        // The tempo: 500 000 µs per beat.
        assert!(
            bytes
                .windows(6)
                .any(|w| w == [0xFF, 0x51, 0x03, 0x07, 0xA1, 0x20])
        );
        // Middle C starts on channel 1 one beat in: 960 ticks, as 0x87 0x40.
        assert!(bytes.windows(5).any(|w| w == [0x87, 0x40, 0x90, 60, 80]));
        assert!(bytes.windows(10).any(|w| w == b"Right hand"));
        assert!(bytes.windows(9).any(|w| w == b"Left hand"));
    }

    #[test]
    fn a_repeated_note_ends_before_it_starts_again() {
        let notes = [note(60, 0.0, 0.5, None), note(60, 0.5, 1.0, None)];
        let bytes = smf_bytes(&notes, &[]);
        let off = bytes.windows(3).position(|w| w == [0x80, 60, 0]).unwrap();
        let second_on = bytes
            .windows(3)
            .enumerate()
            .filter(|(_, w)| *w == [0x90, 60, 80])
            .nth(1)
            .unwrap()
            .0;
        assert!(off < second_on);
        assert!(bytes.windows(5).any(|w| w == b"Piano"));
    }

    #[test]
    fn each_channel_gets_the_pedals_once_around_its_notes() {
        let notes = [
            note(60, 0.0, 1.0, Some(Hand::Right)),
            note(48, 0.0, 1.0, Some(Hand::Left)),
            note(64, 0.5, 1.0, None),
        ];
        let pedals = [
            Pedal {
                pedal: PedalKind::Sustain,
                onset: 0.0,
                offset: 1.0,
            },
            Pedal {
                pedal: PedalKind::Soft,
                onset: 0.5,
                offset: 0.75,
            },
        ];
        let bytes = smf_bytes(&notes, &pedals);
        let count = |pattern: &[u8]| {
            bytes
                .windows(pattern.len())
                .filter(|w| w == &pattern)
                .count()
        };
        // Channel 1 (the right hand's track, not the notes of no hand) and channel 2.
        assert_eq!(count(&[0xB0, 64, 127]), 1);
        assert_eq!(count(&[0xB1, 64, 127]), 1);
        assert_eq!(count(&[0xB0, 67, 127]), 1);
        // Down right after the note it holds starts; up right after it ends (2 beats in).
        assert!(
            bytes
                .windows(7)
                .any(|w| w == [0x90, 60, 80, 0x00, 0xB0, 64, 127])
        );
        assert!(
            bytes
                .windows(9)
                .any(|w| w == [0x80, 60, 0, 0x00, 0xB0, 64, 0, 0x00, 0xFF])
        );
    }

    #[test]
    fn pedals_without_notes_have_a_track() {
        let pedal = Pedal {
            pedal: PedalKind::Sustain,
            onset: 0.5,
            offset: 1.0,
        };
        let bytes = smf_bytes(&[], &[pedal]);
        assert_eq!(bytes.windows(4).filter(|w| w == b"MTrk").count(), 2);
        // Down a beat in (960 ticks), up a beat later.
        assert!(bytes.windows(5).any(|w| w == [0x87, 0x40, 0xB0, 64, 127]));
    }

    #[test]
    fn a_note_lasts_at_least_a_tick() {
        let bytes = smf_bytes(&[note(60, 1.0, 1.0, None)], &[]);
        // On at 1920 ticks, then off one tick later.
        assert!(bytes.windows(4).any(|w| w == [0x01, 0x80, 60, 0]));
    }

    #[test]
    fn non_finite_and_extreme_timestamps_do_not_panic() {
        assert_eq!(ticks(f64::NAN), 0);
        assert_eq!(ticks(f64::INFINITY), 0);
        assert_eq!(ticks(f64::NEG_INFINITY), 0);
        assert_eq!(ticks(-5.0), 0);
        assert_eq!(ticks(f64::MAX), 0);

        let notes = [
            note(60, f64::NAN, f64::INFINITY, None),
            note(62, 1e20, 1e20, Some(Hand::Right)),
        ];
        let pedals = [Pedal {
            pedal: PedalKind::Sustain,
            onset: 1e20,
            offset: f64::INFINITY,
        }];
        let bytes = smf_bytes(&notes, &pedals);
        assert_eq!(&bytes[..4], b"MThd");
    }
}
