//! Musical keys: the 30 a key signature can show.

use crate::{DomainError, Result};

/// The 30 keys a key signature can show, from seven flats to seven sharps: for each signature,
/// its major key and then its relative minor.
pub const KEYS: [&str; 30] = [
    "Cb major", "Ab minor", "Gb major", "Eb minor", "Db major", "Bb minor", "Ab major", "F minor",
    "Eb major", "C minor", "Bb major", "G minor", "F major", "D minor", "C major", "A minor",
    "G major", "E minor", "D major", "B minor", "A major", "F# minor", "E major", "C# minor",
    "B major", "G# minor", "F# major", "D# minor", "C# major", "A# minor",
];

/// Most keys a song is noted to pass through besides its own.
pub const MAX_OTHER_KEYS: usize = 12;

/// `text` as one of the [`KEYS`], ignoring case, the spaces around and between its words and
/// how the accidental is written (`♭` or `b`, `♯` or `#`): "eb  Major" is "Eb major".
pub fn parse_key(text: &str) -> Result<&'static str> {
    let wanted = text
        .replace('♭', "b")
        .replace('♯', "#")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    KEYS.iter()
        .find(|key| key.eq_ignore_ascii_case(&wanted))
        .copied()
        .ok_or_else(|| {
            DomainError::Invalid(format!(
                "not a key: {text:?} (a key is written like \"Eb major\" or \"F# minor\")"
            ))
        })
}

/// The keys a song passes through besides its own (`own`): each one of the [`KEYS`], without
/// repeats, in the order given.
pub fn clean_other_keys(keys: &[String], own: Option<&str>) -> Result<Vec<String>> {
    let mut clean: Vec<String> = Vec::new();
    for key in keys {
        if key.trim().is_empty() {
            continue;
        }
        let key = parse_key(key)?;
        if Some(key) != own && !clean.iter().any(|kept| kept == key) {
            clean.push(key.to_owned());
        }
    }
    if clean.len() > MAX_OTHER_KEYS {
        return Err(DomainError::Invalid(format!(
            "a song passes through at most {MAX_OTHER_KEYS} other keys"
        )));
    }
    Ok(clean)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_read_however_they_are_written() {
        assert_eq!(parse_key("Eb major").unwrap(), "Eb major");
        assert_eq!(parse_key("  eB   MAJOR ").unwrap(), "Eb major");
        assert_eq!(parse_key("F♯ minor").unwrap(), "F# minor");
        assert_eq!(parse_key("D♭ major").unwrap(), "Db major");
        for bad in ["", "H major", "Fb major", "E# minor", "C dorian", "Cmajor"] {
            assert!(parse_key(bad).is_err(), "{bad} is not a key");
        }
    }

    #[test]
    fn every_signature_has_its_major_and_its_minor() {
        let majors = KEYS.iter().filter(|key| key.ends_with(" major")).count();
        assert_eq!((majors, KEYS.len() - majors), (15, 15));
        for key in KEYS {
            assert_eq!(parse_key(key).unwrap(), key);
        }
    }

    #[test]
    fn other_keys_are_kept_once_and_never_the_songs_own() {
        let keys = [
            "c minor".to_owned(),
            " ".to_owned(),
            "Ab major".to_owned(),
            "C minor".to_owned(),
            "Eb major".to_owned(),
        ];
        assert_eq!(
            clean_other_keys(&keys, Some("Eb major")).unwrap(),
            ["C minor", "Ab major"]
        );
        assert!(clean_other_keys(&["Dorian".to_owned()], None).is_err());
        let too_many: Vec<String> = KEYS.iter().take(13).map(|key| (*key).to_owned()).collect();
        assert!(clean_other_keys(&too_many, None).is_err());
    }
}
