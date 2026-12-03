---
"@awthaq/organization": minor
---

Roster apply, `rename` and team-member add now give a typed answer, or converge, when another call changes the same team at the same time. On a race, roster apply skips a team membership that the other call already removed or already added (no error, no event and no after-hook for that row) and returns only the rows it wrote, so its `added` and `removed` lists and its `OrganizationTeamMemberAddedEvent` and `OrganizationTeamMemberRemovedEvent` events agree. Roster apply (adds or a rename), `rename` and team-member add answer `TeamNotFound` when the team was removed concurrently; before, a rename or roster write on a removed team died with a `RowVanished` defect, and an add on a removed team succeeded and left a team membership for a team that no longer exists. The vetoes still run for every requested row before any write.

Migration: a caller that matched a `RowVanished` defect from a roster apply or `rename` race, or that counted on a duplicate roster add or a repeated remove failing, now sees a skipped row or `TeamNotFound`. Unraced answers are unchanged. No wire, schema or index change.
