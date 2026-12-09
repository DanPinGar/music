-- The artistic movement or period of the song each video plays ("Barroco", "Jazz") and its
-- style or form within it ("Stride", "Nocturno"), both in the user's words.
ALTER TABLE videos ADD COLUMN movement TEXT;
ALTER TABLE videos ADD COLUMN style TEXT;
