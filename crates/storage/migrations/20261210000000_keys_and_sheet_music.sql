-- The key each song is written in ("Eb major"), the other keys it passes through (a JSON
-- array of keys), and its sheet music: a PDF in the video's media folder and the web address
-- it came from.
ALTER TABLE videos ADD COLUMN musical_key TEXT;
ALTER TABLE videos ADD COLUMN other_keys TEXT NOT NULL DEFAULT '[]';
ALTER TABLE videos ADD COLUMN sheet_music_file TEXT;
ALTER TABLE videos ADD COLUMN sheet_music_source TEXT;
