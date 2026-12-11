# Agent rules

- Rubix Player backend objects use the `player_` prefix and require `player_session_allowed()` in RLS; why: a revoked Player device session must lose all Player access.
- Rubix Connect realtime topics are exactly `connect:user:<auth uid>`, guarded by restrictive policies; why: no other policy may grant cross-account Connect access.
- `docs/rubix-player/` keeps the reviewed Player SQL as applied; why: audit trail for the externally prepared package.
