-- Existing rows remain Full XI. Keep pack-wide receipt codes unique.
ALTER TABLE submissions ADD COLUMN game_mode TEXT NOT NULL DEFAULT 'full'
  CHECK (game_mode IN ('full','express'));
CREATE INDEX submission_mode_ranking ON submissions(pack_id,game_mode,score DESC,guesses ASC);
