---
"@awthaq/organization": minor
---

Team create, team-member add and roster apply now run under the organization's live gate, so a team or team membership can no longer land under an organization that an organization deletion removed meanwhile (a gone or suspended organization answers `OrganizationNotFound`, rolling back anything written). To keep vetoes out of the gate, `BeforeAddTeamMember` now runs before the team is written during team create: for each initial member, after `BeforeCreateTeam` and before the unit of work, with the id the team will get (its payload is unchanged), so a vetoed roster member leaves nothing written on any backend. `TeamRecords.createTeam` accepts an optional `id` for this; without it the records generate the id as before. A roster apply with nothing to add or remove now also takes the gate, so it refuses when the organization went away after its early check.

Migration: a `BeforeAddTeamMember` hook that read the new team during team create (for example looked it up by `teamId`, or counted its members) must not expect to find it; the id is the team's final id but nothing exists under it yet. Hooks on team-member add and roster apply are unchanged.
