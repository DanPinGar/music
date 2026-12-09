-- The harmonic analysis of each song, written by hand from its score and published analyses
-- (the app does not compute it), as one JSON document: sections, chords, cadences,
-- modulations, non-chord tones and voice leading.
CREATE TABLE harmonies (
    video_id   TEXT PRIMARY KEY NOT NULL REFERENCES videos (id),
    analysis   TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;
