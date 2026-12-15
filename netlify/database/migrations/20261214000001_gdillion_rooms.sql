CREATE TABLE gdillion_rooms (
  scope text NOT NULL,
  code text NOT NULL CHECK (code ~ '^[A-Z2-9]{6}$'),
  revision integer NOT NULL CHECK (revision > 0),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  expires bigint NOT NULL,
  PRIMARY KEY (scope, code)
);
CREATE INDEX gdillion_rooms_expiry_idx ON gdillion_rooms (scope, expires);
CREATE INDEX gdillion_listed_lobbies_idx ON gdillion_rooms (scope, ((state->>'created')::bigint) DESC)
 WHERE state->>'visibility' = 'listed' AND state->>'phase' = 'lobby';
