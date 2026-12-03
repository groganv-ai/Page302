CREATE TABLE vs_squads (
 submission_id INTEGER PRIMARY KEY REFERENCES submissions(id),
 snapshot TEXT NOT NULL
);
CREATE TABLE vs_challenges (
 id TEXT PRIMARY KEY,
 pack_id TEXT NOT NULL REFERENCES packs(id),
 game_mode TEXT NOT NULL CHECK(game_mode IN ('full','express')),
 creator_submission_id INTEGER REFERENCES submissions(id),
 created_at TEXT NOT NULL,
 parent_id TEXT UNIQUE REFERENCES vs_challenges(id)
);
CREATE TABLE vs_participants (
 id TEXT PRIMARY KEY,
 challenge_id TEXT NOT NULL REFERENCES vs_challenges(id),
 submission_id INTEGER NOT NULL REFERENCES submissions(id),
 completed_at TEXT NOT NULL,
 opponent_id TEXT REFERENCES vs_participants(id),
 result_version INTEGER NOT NULL,
 UNIQUE(challenge_id,submission_id),
 UNIQUE(challenge_id,result_version)
);
CREATE INDEX vs_participants_challenge ON vs_participants(challenge_id);
CREATE TRIGGER vs_squads_immutable BEFORE UPDATE ON vs_squads BEGIN SELECT RAISE(ABORT,'Completed squad is immutable'); END;
CREATE TRIGGER vs_participants_immutable BEFORE UPDATE ON vs_participants BEGIN SELECT RAISE(ABORT,'Matchup is immutable'); END;
