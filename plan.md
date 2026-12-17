# Travian alliance tool: build roadmap

## Purpose and principles

This is a coordination tool for a Travian: Legends alliance, built to replace Travco. Defense calls are the first feature and the measure of whether the tool works. Since 2026-12-16 it also aims to take over what the alliance uses Gettertools for, where that gains from what Testudo already knows. See "Covering what Gettertools does".

The owner is a solo developer with no hard deadline. The tool serves one alliance first and must be able to take on other alliances later without a rewrite.

This document is a build plan for a coding agent. Each phase lists scope, acceptance criteria and what is out of scope. Build phases in order and do not start a phase until the previous one meets its criteria.

Every feature must meet these rules:

- **No explanation needed.** A member can use any feature without a video or a guide. If a screen needs instructions, redesign the screen.
- **Least-effort sync.** Travian allows a tool no way to read the game but the player copying a page and pasting it. So syncing costs one copy and one paste, and no feature may cost a member more than that.
- **Free to sync.** Syncing is never a paid feature.
- **Discord first for members.** Members act from Discord. The web UI is for planning, overviews and settings.
- **Numbers come from the game.** Progress on a call is measured from the game pages members paste, not from what they type.

## Hard constraints

Nothing of this tool runs in the game or reads it. Game data reaches Testudo in two ways only: the public map export, and game pages a player copies by hand and pastes into the web UI. This is the one rule that cannot be traded away, because breaking it risks bans for every member.

Travian's Customer Services answered the owner twice, passed on here on 2026-12-07 and 2026-12-08.

About an extension that reads every page the player opens: "Automatically collecting or scanning live data from the page is prohibited. This is explained in the rules and terms. You must either copy and paste the data by hand or use the map.sql data we release each night."

About an extension that reads the page only when the player presses a button: "Nothing is permitted to read the page. You can use a copy and pase phaser where you copy the whole page and paste the static content (like getter tools) but anything that reads the live page can result in a ban. This is explained in the T&Cs. We also do not provide approval for any extension bot or tool (even gettertools is not approved), Use of any extension can lead to a ban as the rule and T&C specifically state no modification (which includes browser extensions)."

The browser extension built in phase 0 did the first and then the second. It was removed on 2026-12-08 and must not come back in any form.

The tool must never:

- Ship or ask for a browser extension, a userscript, a bookmarklet or anything else that runs in the game's pages or reads them.
- Send any request to a Travian server but the download of the public map export.
- Ask for, read or store the player's Travian password or session cookie.
- Act in the game in any way.

The tool may:

- Read a game page the player has copied and pasted into the web UI. The page is read in the player's browser and only what the parsers took from it is sent on.
- Import the map export Travian publishes each night.

Travian approves no tool, this one included, so the answer above is the whole of what there is to go by. If a later feature seems to need more than this, stop and raise it with the owner instead of building it.

## Architecture

The tool has three parts and data flows one way out of the game: the player pastes a page into the web UI, which reads it, and the backend decides everything else.

&#91;embedded content: architecture · 5 components and the game page\]

Nothing flows back into the game. The bot and the web UI both read and write through the backend, which owns the database.

| Part | Job | Used by |
| --- | --- | --- |
| Backend | Stores data, creates draft calls, matches reinforcements to calls, closes calls | The other two parts |
| Discord bot | Posts and updates calls, takes button clicks, sends pings and reminders | Every member, daily |
| Web UI | Reading pasted game pages, onboarding, call details, manual entry, settings, later overviews and planning | Every member to paste pages, def leaders for the rest |

## Data model

Every record belongs to a group, and a group belongs to one gameworld. That single rule is what lets the tool serve many alliances later, so apply it from the first migration.

| Entity | What it holds | Notes |
| --- | --- | --- |
| Gameworld | Server address, speed, start date | One per Travian server |
| Map village | Coordinates, name, owner, alliance, population | Imported from the gameworld's public map export. Verify the export's address and format in phase 0 |
| Map player | A player's population over all their villages, and when it last grew | What the inactive finder works from, as each import replaces the map whole |
| Map player day | A player's population, village count and alliance on one night | The map's past, kept for as long as the gameworld. An alliance's night is the sum of its players' |
| User | Discord identity | No passwords stored |
| Group | An alliance on one gameworld, its Discord server and channel settings | The tenant boundary |
| Membership | User in a group, with a role: member, def leader or admin | Admin comes from Manage Server in Discord, or is given by hand like def leader |
| Account | A Travian player on a gameworld | Several users can share one account, for duals and sitters |
| Village | A village owned by a synced account | Links to its map village |
| Capture | Page type, time, parser version, parsed payload | Audit trail and a way to reprocess after parser fixes |
| Incoming attack | Target village, origin village, landing time, first seen | Deduplicated across repeated captures |
| Def call | Target, landing time, amount needed, status, Discord message | Statuses: draft, open, landed, cancelled. Filled is not a status: it follows from what has been sent |
| Pledge | A member's "I'm sending" on a call | May exist without a matching reinforcement |
| Reinforcement | Origin, destination, units, arrival time | Captured from the sender's game pages |
| Troop snapshot | Units per village at a point in time | Kept on the village since 2026-12-16: the troops that belong to it, wherever they are, and when they were read. Since 2026-12-17 also what stood for the village at the end of each day in UTC on which a page gave its troops. A village that is lost takes its days with it |

Attribute every capture to the account shown on the page, not to the logged-in user. A sitter playing someone else's account must update that account's data.

Groups and membership follow these rules:

- One Discord server can hold several groups, one per gameworld. Each has its own def channel.
- A user who is in a group's Discord server is a member of that group. Manage Server on that Discord server makes them an admin of the group; anyone else joins as a plain member.
- A group has no def leaders until an admin makes somebody one. A group's admin adds the def leader or admin role to somebody by hand, on the group's settings page, after the group is created. The higher of that and the role from Discord counts, so a role added by hand never takes away what Discord gives. Nobody changes their own.
- Anyone can sign in. Creating a group needs a right that the owner of the installation grants to a user, plus Manage Server on the Discord server. Taking the right away leaves existing groups working.
- The bot does nothing in a Discord server that has no group.
- A group's admin links it to its Travian alliance, picked from the alliances on the gameworld's map. The alliance's player count on the map is what "how much of the alliance is in Testudo" is measured against.
- A user belongs to at most one group per gameworld. If two of their Discord servers have a group on the same gameworld, they stay in the one they joined first, so one alliance's data never reaches another.
- A capture goes to the group the user belongs to on the gameworld of the captured page.
- A pasted page does not say which gameworld it is from. It goes to the group it was pasted into, and is refused unless a village on it belongs to that account on that gameworld's map.

## Phase 0: Foundations

Phase 0 ends when a blank version of every part runs end to end and the open decisions below are settled.

Status: complete on 2026-12-03. Error reporting, backups and the two rally point samples moved to phase 1, under Carried over from phase 0. The extension, its pairing flow and its network test, listed below as built, were removed on 2026-12-08 after Travian's answer under Hard constraints.

Owner tasks, not for the agent:

- [x] Ask Travian Customer Services whether a read-only extension is allowed, and record the answer in this doc. It is not. The answers are quoted under Hard constraints.
- [ ] Create the Discord application and a test Discord server.
- [x] Save a sample game page showing the village list.

Agent tasks:

- [x] Settle each item in Open decisions with the owner, then record the choice there.
- [x] Set up one repository holding the extension, backend, web UI, bot and a shared parsers package.
- [x] Create the database schema for the phase 1 entities in Data model.
- [x] Build Discord login for the web UI.
- [x] Build the extension pairing flow: the member signs in on the web UI and the extension connects without pasting a key.
- [x] Import map data for one gameworld and refresh it daily.
- [x] Add an automated test that fails if the extension sends any request to a Travian host.
- [x] Set up deployment.

Acceptance criteria:

- A signed-in user with the extension installed sees "connected" in the extension popup and on the web UI.
- The extension recognises which gameworld and account a game page belongs to.
- The network test passes in continuous integration.

## Phase 1: Def call MVP

Phase 1 delivers one complete loop: an attack is seen, a call goes out in Discord, members send troops, and the call tracks itself to a close. Nothing outside that loop belongs in this phase.

Status on 2026-12-16: the whole loop is built. A member creates a call in the web UI, the bot posts it and keeps the message current, members answer and log sent troops from Discord or the web UI, and the call closes at landing time. Troops a member sends are read from their rally point, when they paste that page into Testudo, and counted on the call as verified. Any pasted page says which of the player's villages are under attack, and those show on the dashboard. A pasted rally point gives the attacks on their way to its village, and they make a draft that the attacked player, a def leader or an admin opens by saying how much defense is needed, or dismisses.

What the attack reading rests on, and where it stops:

- One saved page, with one raid on its way. A normal attack is assumed to be listed the same way under its own name, and no saved page shows one yet.
- The rally point of a village lists the attacks on that village only, so a player under attack in three villages pastes three rally points.
- The village list marks a village as under attack and does not say by how many, so the dashboard shows the mark and not a count.
- The page does not say which troops are coming. A call shows where each attack comes from and when it lands.
- A draft lands when the first of its attacks does. Attacks still on their way after that make a new draft the next time the rally point is pasted. So do new attacks on a village whose draft was dismissed, while the dismissed attacks stay dismissed.
- A village leaves the dashboard's list of those under attack when the attacks its rally point showed have landed. If the player pasted another page between that reading and the landing, more attacks may have been sent that no page here shows, so the village stays listed as "Seen attacks landed" until they paste again. No page read so far says how many attacks are on their way to a village, which is what would settle it without a paste.
- A draft is the village's one call in progress, so a call by hand for that village is refused while it waits. A member who is neither the attacked player nor a leader can then only wait for one of them. Decide whether any member should be able to open a draft.

### Carried over from phase 0

Owner tasks:

- [x] Save a rally point page showing an incoming attack. The parser for attacks cannot be written without it.
- [x] Paste a live rally point with an attack on its way, and open the draft it makes. Done on 2026-12-16: the attack was read, made one draft, and the opened call was posted in Discord. It was a raid, like the one on the saved page.
- [ ] Paste a rally point with a normal attack on its way. Both pages read so far show a raid, and a normal attack is only assumed to be listed the same way.
- [x] Save a rally point page showing an outgoing reinforcement.
- [ ] Turn on server backups before the alliance runs real calls.

Agent tasks:

- [ ] Set up error reporting with Sentry before members use the tool.
- [ ] Add a nightly database dump to storage off the server, together with the backups.

### Before members use it

Owner tasks:

- [ ] Get a domain for Testudo and add it as a redirect in the Discord developer portal. The temporary address is blocked by at least one internet provider's DNS.
- [x] Keep Travian support's written answers on file. They are quoted under Hard constraints.
- [x] Paste real game pages from Chrome and from Firefox and see that they are read. Done on 2026-12-11 with a rally point from the live game: from Chrome its villages and reinforcement were read and the arrival time matched the game's, and a paste from Firefox was read as well.
- [x] Paste a scout report from the live game for a village with an open scouting request, and see it posted in Discord. Done on 2026-12-16: the owner asked for a village to be scouted, pasted the report, and it was read and posted in Discord. The server has the request as scouted and no parser failure.

Agent tasks:

- [ ] Move the server to the domain.
- [x] Write the privacy policy page: what is read from a pasted page, where it goes, who sees it. Built on 2026-12-16 at /privacy, linked from the foot of every page and open without signing in. It says what the code does today, so it changes with the code: when troops at home are read in phase 2, when Sentry is set up, and when deletion is built, which it now says does not exist. It names nobody to write to, only the group's admins in Discord. Whether to name the owner or an address is the owner's to decide.
- [ ] Let a member ask for their data to be deleted, and delete a gameworld's data 30 days after it ends.

Saved game pages hold the owner's account details and stay out of the repository. The tests against them run only where the pages exist locally, so anonymise a set and commit it if continuous integration should cover real pages.

### The loop

1. A member copies their rally point and pastes it into Testudo. The web UI reads the incoming attacks and sends them to the backend.
2. The backend creates a draft call per attacked village, grouping all attacks on that village.
3. The attacked member or a def leader confirms the draft and sets how much defense is needed.
4. The bot posts the call in the group's def channel with target, landing time, amount needed and progress.
5. Members click "I'm sending" on the Discord message, then send troops in the game.
6. The sender copies their rally point and pastes it into Testudo, the web UI reads the outgoing reinforcement and the backend adds it to the call.
7. The bot edits the same message as progress changes.
8. The call closes when the attack lands or when someone cancels it. A filled call stays open until then, because troops already on their way still need recording.

### Scope

Reading pasted pages, in the web UI:

- A box on the dashboard that takes a pasted game page and says what was read from it. Since 2026-12-17 a paste anywhere on the dashboard is taken the same way, so nobody has to find the box first. Asked for by the owner, who did not want to scroll to it.
- Parse the rally point's incoming attacks and outgoing reinforcements, and the village list in the sidebar with its mark on a village under attack.
- Report a parser that cannot read a page: which parser, what kind of page by the names its own markup gives it, the name of the error and the day the web UI was built. Nothing from the page itself. The owner sees the reports, counted, on the settings page.

Backend:

- An ingest endpoint that is safe to call repeatedly with the same data.
- Matching of captured reinforcements to open calls by destination village and arrival before landing time. Every reinforcement a member's rally point shows is kept, with or without a call, so that a call made after the troops left still counts them while they are on their way.
- A scheduled job that closes calls at landing time.

Discord bot:

- One message per call, edited in place, with a thread for discussion.
- Buttons: "I'm sending", "Can't help", "Log sent troops" and "Cancel call". Pressing one needs no earlier sign-in to the web UI.
- A press is answered only on the message this installation posted for that call.
- Landing times shown with Discord timestamps so each member sees their own local time.
- A new call mentions the defenders with a synced village near the attacked one. An admin marks who is a defender and sets the distance in fields. The attacked player and the caller are left out, and so is everybody past the 25 nearest.

Web UI:

- Onboarding: sign in with Discord, be in a group, paste a first game page.
- An owner-only page for granting and removing the right to create groups.
- Group creation: an admin adds the bot to their Discord server, then picks that server, the gameworld, and the channels for def calls and for scout reports. Roles are given afterwards, on the group's settings page.
- A dashboard per group as the main page, with a group selector at the top: the drafts and open calls, and the alliance's status (members, synced accounts, how much of the alliance on the map is synced). Only def leaders and admins get the status, and only while a player of the alliance is still missing. Since 2026-12-17 it is laid out as a dashboard and not as one list: what needs action on the left, the panel a game page is sent from and the alliance's status on the right, and in its head the time until the next call lands. On a narrow screen the panel for the game page comes first.
- A settings page per group for its admins: the group's alliance, the def channel, how near a defender must be to be pinged, who has which role and who is a defender.
- On the dashboard, the villages under attack: those whose attack count, read from the village list on a pasted page, was above zero within the last day, each with how old that reading is and a link to call for defense or to the call already out.
- On the dashboard, a member's own readiness as shields: everything read for their accounts less than 24 hours old. Each new kind of capture adds a shield.
- A page per call showing who sent what.
- A form to create a call by hand from coordinates, landing time and amount.
- A way to add a reinforcement by hand, marked as unverified.

### Rules for this phase

- **Never post a call automatically.** Most incoming attacks in Travian are fakes, so a person always confirms a draft.
- **A call made by hand is posted at once.** The person making it is the confirmation, so only calls from captured attacks start as drafts. Any member of the group can make one, for any coordinates.
- **One call in progress per village.** Sent troops are matched to a call by their destination, so a second call for the same village is refused until the first has closed.
- **The caller can cancel too.** Besides the attacked member, def leaders and admins.
- **Manual entry is a fallback.** Copying a whole page is awkward on a phone, so hand-entered reinforcements are allowed and shown as unverified.
- **One unit for amounts.** Express defense needed and sent as crop upkeep of the troops, with a free-text note. Infantry and cavalry defense values come in phase 2.

### Acceptance criteria

- A new member gets from a Discord link to a first pasted page in under 2 minutes without written instructions.
- An incoming attack appears as a draft within 10 seconds of the member pasting their rally point.
- Pasting the same attack again never creates a second draft.
- A pasted reinforcement updates the call's Discord message within 10 seconds.
- A call closes on its own at landing time and its message shows the final result.
- Only the attacked member, def leaders and admins can confirm or cancel a call.
- Every parser has tests that run against saved game pages.
- When a parser fails, the web UI reports the kind of page and the build to the backend, and tells the member that the page could not be read.

### Out of scope

- Travel times and "who can arrive in time".
- Troop counts and alliance overviews.
- Offense planning.
- Translations, self-service signup for other alliances and payments.

## Scouting requests

Asked for by the owner on 2026-12-10, beside the phases: a member asks the group to scout a village, another says they will, and the scout's report reaches whoever asked.

Status on 2026-12-16: built, and tried by the owner with a report of resources from the live game, which was read and posted in Discord.

Owner tasks:

- [x] Save a scout report as the browser copies it.
- [x] Save a report of scouts who looked at defenses. Saved on 2026-12-16, and read since.
- [ ] Paste a report of defenses from the live game for a village with an open request for defenses, and see it posted in Discord.

Built:

- A member asks for a village to be scouted, by its coordinates and with an optional note. The request is listed on the group's dashboard.
- A new request is posted in the group's channel for scout reports, with the village, what to scout, the note and who asks, and a button that opens the dashboard. Nobody is mentioned. Asked for by the owner on 2026-12-17. The post is not changed afterwards: it does not say who scouts, nor that the request was cancelled. When it cannot be posted, the request is on the dashboard all the same and the asker is not told.
- The asker chooses what to scout, troops and resources or troops and defenses, as the game sends scouts for one or the other. Nothing is chosen for them. Asked for by the owner on 2026-12-16.
- A village has one open request of each kind at a time.
- A member says "I'll scout it" on a request, and the group sees who. One member at a time, and they can step back.
- Whoever asked, def leaders and admins can cancel a request.
- A pasted report of scouts is read, of either kind: the village, its troops and how many scouts went and died, and then its resources and cranny, or the buildings the scouts saw with their levels.
- When the village has an open request for what the report shows, the bot posts the report in Discord with a mention of whoever asked, and the request closes. A report on a village nobody asked about is sent nowhere, and so is a report of the one kind on a village with a request for the other only.
- Only a report from after the request answers it. The report's date is in the time zone the game holds for the player, which it takes from their browser, so the web UI reads it in the browser's time zone.
- The report is kept in Discord only. When it cannot be posted, the request stays open and the member is told to paste again.
- Reports go to the group's channel for scout reports, picked when the group is created like the one for def calls, and changed in its settings.

Known limits:

- The one saved report of defenses shows a village with a rally point and nothing else. A village with a wall or a residence is taken to list them the same way, one building after the other. If it does not, the report is said to be unreadable and the problem is reported.
- Nothing on a report says that it is one of scouts. A report of defenses is known by listing buildings with their levels and no resources. An attack with rams or catapults is taken not to look like that, which no saved page shows.
- Buildings are named as the scout's game names them, so in the scout's language.
- Units are named as the scout's game names them, so in the scout's language.
- Only a date written as day.month.year is read, the one way a saved page shows. A report dated another way is reported as unreadable, which says when another way is in use.
- A member who has set the game to another time zone than their browser's gets the report's time wrong by the difference.

Out of scope:

- A report of scouts who all died. It tells nothing about the village, so the request is not answered and there is no use in pasting it. Decided by the owner on 2026-12-16.
- A map to pick the village from. Coordinates name a target, and a map waits until the alliance view and offense planning also need one.
- Picking who has scouts, which needs the troop counts of phase 2.

## Players who leave the alliance

Asked for by the owner on 2026-12-11, beside the phases: the leaders are told when a player leaves the alliance, and one of them marks it as handled for all.

Status on 2026-12-11: built.

- The nightly map import compares the players of the group's linked alliance with the night before. Whoever was in it and is not any more is noted: in another alliance, in none, or gone from the map.
- Def leaders and admins see the notices on the dashboard, with who in Testudo plays the account, because leaving the alliance in the game takes nobody out of its Discord server or its group here.
- A leader marks a notice as handled, and it is gone for every leader. Who handled it and when is kept.
- A notice nobody has handled follows the player: it says where they are now, and goes away when they are back in the alliance.
- The map is a day old at most, so a notice comes the night after the player left. An alliance that is gone from the map altogether gives no notices.
- Nothing is posted in Discord about it.

## Tools

Asked for by the owner on 2026-12-11, beside the phases: a tools page next to the alliance dashboard, with the inactive finder as its first tool.

Status on 2026-12-11: built.

- A group has two pages for every member: the dashboard and the tools. Tools that are not about the alliance's defense go on the tools page.
- The inactive finder lists the villages of players whose population has not grown for a number of days, within a distance of one of the member's own villages or of coordinates they give, nearest first.
- It works from the nightly map only. Each import notes, for every player, their population over all villages and whether it is larger than the night before. A player who builds grows, so one who has stood still or shrunk for days is taken to be inactive.
- The group's own alliance and the Natars are left out. The Natars are the player with id 1, checked on one gameworld.
- Counting starts when this is deployed, from the map stored then: a player can be known to have stood still only for as long as Testudo has followed the gameworld. The finder says so when it is asked for more days than that.
- Distance is a straight line and ignores that the map wraps at its edges. At most 100 fields, 60 days and 200 villages.
- Standing still is not proof. A player who only trains troops, or who is at the building limit, does not grow either.

## Covering what Gettertools does

Put on the roadmap by the owner on 2026-12-16. The best organised alliances use Travco for live coordination and Gettertools for statistics, planning and troop bookkeeping. Testudo is to cover both, in the order below, and not feature for feature.

What Gettertools offers, from the menu of its own home page, which names the tools without describing them: a search for inactive and active players, statistics of players and alliances, a map, a troop tool for a member's troops and hero, a battle report archive, defense tables, a crop tool, and calculators for interception, path and speed, culture points, technology, NPC trading and saving troops. Travian's own pages about it could not be opened on 2026-12-16. Summaries of them add attack operations with real and fake waves, an alliance group with members' troops and sitters, and an analysis of incoming attacks. Read Gettertools itself before building any of these.

| Gettertools feature | In Testudo | Where it goes |
| --- | --- | --- |
| Search inactives | Built, as the inactive finder | Done |
| Defense tables | Built, as def calls | Done |
| Troop tool | Built, as the troops page: a member sees the troops of the accounts they play. The hero is counted and nothing else about it is read | Done |
| Alliance troop overview | Def leaders and admins see every account's troops on the same page, as a list with no filters, and charts of the group's attack and defense day by day | Phase 3 for the rest |
| Battle report archive | Scout reports are read, and not kept | Phase 3 |
| Attack operations | Not built | Phase 4 |
| Statistics | Only when a player last grew is kept | Population history, below |
| Path and interception calculators | Not built | Travel time comes with phase 2. No calculator pages |
| Map | Not built | Not planned |
| Crop tool | Not built | Not planned |

The order, and why:

1. **Troop tool.** Phase 2 as it stands. It makes def calls smarter and is what the alliance troop overview and the operations planner are built on.
2. **Report archive.** Members already paste reports to answer scouting requests. Keep every pasted report with the village it is about, and read the other kinds of report. Part of phase 3.
3. **Operations planner.** Phase 4 as it stands. It is the main reason organised alliances use Gettertools, and it needs the troop tool first.

One small task stands beside the phases:

- [x] Keep each night's population of every player and alliance. History starts only when this is built, as it did for the inactive finder, so it is worth storing before anything shows it.

Built on 2026-12-16. Every map import keeps one row for each player on the map, under the day of the import: their population over all villages, how many villages, and their alliance by id and tag. An alliance's night is the sum of its players' rows, so nothing is kept of alliances apart. The nights of a player who is gone from the map stay. Nothing shows the history yet.

- The first night kept is the map that was stored when this was deployed.
- A night takes about 0.8 MB for a gameworld of 7,500 players, so about 300 MB for a year of one gameworld. It is deleted with the gameworld.
- The map is imported once a day, from 05:00 UTC, so that every day has one night. Until 2026-12-16 it was imported when the stored map was a day old, which slipped an hour later each day and left a day without an import about every 24 days. Travian does not say at what hour it publishes the map. If that is later than 05:00 UTC, every night kept is the map of the day before.
- The inactive finder still works from what is kept of each player in one row, and not from these nights.

Left to Gettertools on purpose:

- Calculators and statistics pages. They are free there, work well, and gain nothing from being tied to the alliance's data.
- The crop tool. The nightly map appears to list villages only and not empty fields, so it would need data Testudo has no allowed way to get. Check the map export before taking this as settled.

## Phase 2: Smarter defense

Phase 2 makes the tool do the thinking a def leader does by hand: who has troops, who can arrive in time, and whether the village can feed them.

Start this phase only after the alliance has run real def calls through phase 1 and the owner has collected their feedback.

### Scope

- Sync troop counts per village from the game pages that show them. Built on 2026-12-16, asked for by the owner ahead of the rest of the phase. See below.
- Calculate travel time from each member's villages to the target, using distance, unit speed and gameworld speed.
- Show on each call which members can arrive before landing time and with how much defense.
- Ping only those members in Discord, not the whole channel.
- Express needs and progress as infantry defense and cavalry defense.
- Confirm arrival from the defended member's rally point, so sent and arrived are tracked separately.
- Warn when the reinforcements' upkeep exceeds what the defended village can feed.
- Remind members whose troop data is older than a set age, by Discord DM, at most once a day.

### The troop sync as built

Built on 2026-12-16 from two pages the owner saved from their own account. What is kept for a village is the troops that belong to it, wherever they are: at home, on their way, or standing in another village.

- The troops tab of the village statistics gives every village of the account at once, from its list of own troops. Its other lists are not read.
- A village's rally point overview gives that village. The total is worked out there: the troops at home, those on their way out and back, and those standing elsewhere. On the saved pages the two readings agreed.
- A rally point with a filter chosen shows only part of the troops and is not read for them. The game cuts a long list of movements short: on 2026-12-17 another player's rally point announced 13 outgoing movements and showed 10, and their troops could not be read at all. Since then such a page gives the troops of what it shows, marked as not all counted, and the troops page shows them as "at least". Where no troops are kept for the village they are kept as they are. Where some are, the paste shows the kept and the new side by side and the player says whether to update, so pasting a busy rally point cannot quietly make the numbers worse. A page that gives all the troops replaces without asking. Both decided by the owner, who pointed out that a village can have any number of movements.
- Assumed and not yet proven: that every movement out of a village and every troop standing elsewhere is that village's own. The fix for cut-short lists was made from the text of the other player's page and not its markup, so it is not proven that their page now reads. Trapped troops, and troops a village keeps in its own oases, have not been seen on either page.
- The same cut hides outgoing movements from the reader of reinforcements, so those beyond the ones shown are not counted on a call. If the game cuts the incoming list the same way, which has not been seen, attacks beyond those shown are missed too. Nothing tells the player so yet.
- A member sees the troops of the accounts they play. Def leaders and admins see everybody's. Nothing is used by def calls yet.
- Units are shown as drawings with their counts, one drawing for each kind of unit and not for each unit, with the name on hover. Asked for by the owner on 2026-12-17. The drawings are Testudo's own: the game's artwork is Travian's, and using it needs their leave.
- Def leaders and admins see two charts of the group's force day by day, asked for by the owner on 2026-12-17: defense against infantry and against cavalry, and attack. They are the units' own values added up over all troops kept, without heroes, smithy upgrades and walls, and without sorting units into offensive and defensive. A village counts from the day its troops were first read, with what was last kept for it, so the lines also rise as more villages are read. The history starts on the day this was built. The units' values were checked on 2026-12-17 against Travian's own support pages where those give them, and against the tables at travian.kirilloid.ru and two other fan sources for the rest, which agreed on every value. No official page gives the base values of the rams, catapults, chiefs and settlers of the Egyptians, Huns and Spartans, so those rest on the fan sources alone. Worlds with changed units, such as Community Week and Northern Legends, are not told apart.

### Acceptance criteria

- Travel times match the in-game value to within 1 second for 20 test cases covering each tribe.
- A call pings only members who can arrive in time with defensive troops.
- A def leader can see, without leaving the call page, how much defense is confirmed, sent and arrived.
- Each member can see how fresh their own data is and who in the alliance can see it.

### Out of scope

- Battle simulation.
- Recommending which exact troops each member should send.

## Phases 3 to 5

These phases are outlines. Write each one out to the level of phase 1 before starting it, using what the alliance learned from the phases before.

| Phase | Goal | Main pieces | Done when |
| --- | --- | --- | --- |
| 3. Alliance view | Leaders see the alliance at a glance | Troop and village overview with filters, an archive of pasted reports by village, permissions from the group's roles, export to CSV | A def leader answers "how much defense do we have near these coordinates" in under 30 seconds |
| 4. Offense | Plan and run attack operations | Target and wave planner with real and fake waves, send-time calculation, personal reminders by Discord DM. Builds on the troop sync of phase 2 | An operation with 10 attackers runs with no spreadsheet |
| 5. Open up | Other alliances can use the tool | Self-service group creation, translations, privacy policy, a plan for hosting costs | A second alliance sets up with no help from the owner |

Phase 5 keeps syncing free. If the tool needs income, charge for something else.

## Open decisions

Settled with the owner on 2026-12-03, except where marked pending.

| Decision | Choice | Reason |
| --- | --- | --- |
| How game data gets in | The player copies a game page and pastes it into the web UI | The only way Travian allows besides the map export. Decided 2026-12-08 |
| Where pages are parsed | In the web UI, sending structured data only | Raw game pages never leave the browser, which is easier for members to trust |
| Fixing parsers quickly | The parsers ship with the web UI, so a deploy fixes them for everybody at once | No store review stands between a fix and the members |
| Language and runtime | TypeScript for every part, on Node with pnpm workspaces | One language for a solo developer, and parsers shared between web UI and tests |
| Backend | One Hono service that also runs the bot with discord.js | One deployable. Small typed router with little to maintain |
| Database | One Postgres database, accessed with Drizzle | Schema in TypeScript with generated SQL migrations |
| Web UI | React and Vite single-page app, served by the backend | No second server |
| Sign-in | Discord only | Every member is assumed to have Discord. Roles and button clicks need the Discord identity anyway |
| Hosting | One Hetzner VPS running Docker Compose, with Postgres on the same server. Backups start in phase 1 | Cheapest at one-alliance scale. Move to managed Postgres later |
| Error reporting | Sentry for backend and web UI, set up in phase 1 | Parser failures go to the tool's own backend |
| Data retention | Delete a gameworld's data 30 days after it ends | Limits what is held and what can leak |
| Product name | Testudo | Needed for the Discord application |
| Travian's answer on the extension | No extension of any kind, and nothing that reads the live page. Recorded 2026-12-08 | The extension was removed |

## Risks

| Risk | How the plan handles it |
| --- | --- |
| Travian changes its page markup and parsers break | Parser tests on saved pages, failure reports from the web UI, and a fix that reaches everybody with a deploy |
| Travian objects to the tool | Nothing runs in the game: pasted pages and the map export only, as Customer Services described. Travian approves no tool, so some risk stays |
| Members will not copy and paste | One copy and one paste per sync, the dashboard says what each paste brought, and calls made and answered by hand need no paste at all |
| Members play on phones, where copying a page is awkward | Hand-entered reinforcements and hand-created calls work from the web UI and Discord |
| Fake attacks flood the def channel | Drafts are never posted without a person confirming |
| Members distrust sharing troop data | Clear "who can see this" on every screen, roles given by the group's admins, short data retention |
| A spy joins the group | Admins can remove a member at once. An audit log records who viewed overviews |
| Scope grows before defense works | Each phase has an out of scope list. Phase 2 does not start until real calls have run on phase 1 |

## Sources

- [Travian: Legends game rules](https://travian.com/gamerules)
- [How can I remove a bot or script from my browser? (Travian support)](https://support.travian.com/en/articles/122-how-can-i-remove-a-bot-script-from-my-browser)
- [Travco (beta) extension, Chrome Web Store](https://chrome.google.com/webstore/detail/travco-beta/kfifhgicpgnncpabikgmnbdifjhcjgkf)
- [Gettertools](https://www.gettertools.com/), its home page, read on 2026-12-16
- [Useful tools (Travian support)](https://support.travian.com/en/support/solutions/articles/7000092482-useful-tools), known from search results only
