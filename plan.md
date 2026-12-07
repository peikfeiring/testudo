# Travian alliance tool: build roadmap

## Purpose and principles

This is a coordination tool for a Travian: Legends alliance, built to replace Travco. Defense calls are the first feature and the measure of whether the tool works.

The owner is a solo developer with no hard deadline. The tool serves one alliance first and must be able to take on other alliances later without a rewrite.

This document is a build plan for a coding agent. Each phase lists scope, acceptance criteria and what is out of scope. Build phases in order and do not start a phase until the previous one meets its criteria.

Every feature must meet these rules:

- **No explanation needed.** A member can use any feature without a video or a guide. If a screen needs instructions, redesign the screen.
- **Zero-effort sync.** Data reaches the tool as a side effect of playing normally. Members never copy, paste or click to sync.
- **Free to sync.** The extension and syncing are never paid features.
- **Discord first for members.** Members act from Discord. The web UI is for planning, overviews and settings.
- **Numbers come from the game.** Progress on a call is measured from synced data, not from what members type.

## Hard constraints

The extension reads a game page only when the player presses Send in the extension's popup, and then only the page they are looking at. This is the one rule that cannot be traded away, because breaking it risks bans for every member who installs it.

Travian's Customer Services answered the owner, who passed the answer on here on 2026-12-07, about an extension that reads every page the player opens and sends it without a click: "Automatically collecting or scanning live data from the page is prohibited. This is explained in the rules and terms. You must either copy and paste the data by hand or use the map.sql data we release each night." The extension did exactly that until then, and was changed to read on a press only. Whether a press is enough is not answered: the reply names only pasting by hand and the map export. The owner is asking. Until Travian says yes, the extension goes to nobody, and a no means moving to pasting pages into the web UI.

The [Travian: Legends game rules](https://travian.com/gamerules) forbid scripts and bots that automate actions on the account or resemble premium features. Travian's [support guidance](https://support.travian.com/en/articles/122-how-can-i-remove-a-bot-script-from-my-browser) asks players to contact Customer Services when unsure whether an extension is allowed.

The extension must never:

- Read anything from a game page by itself: on page load, on a timer, or on anything but the player's press on Send.
- Send any request to a Travian server, including fetching pages in the background or on a timer.
- Click, fill in or submit anything in the game.
- Navigate the player to a game page or open game tabs.
- Add, hide or change anything in the game's interface.
- Read or store the player's Travian password or session cookie.

The extension may:

- Read the content of the game page the player is looking at, once for each press on Send.
- Send parsed data to this tool's own backend.
- Show status in its own popup and toolbar icon.

If a later feature seems to need more than this, stop and raise it with the owner instead of building it.

## Architecture

The tool has four parts and data flows one way out of the game: the extension reads when the player says so, and the backend decides everything else.

&#91;embedded content: architecture · 5 components and the game page\]

Nothing flows back into the game. The bot and the web UI both read and write through the backend, which owns the database.

| Part | Job | Used by |
| --- | --- | --- |
| Extension | Reads the game page the player sends with a press in its popup, and sends the parsed data to the backend | Every member, with one press per page |
| Backend | Stores data, creates draft calls, matches reinforcements to calls, closes calls | The other three parts |
| Discord bot | Posts and updates calls, takes button clicks, sends pings and reminders | Every member, daily |
| Web UI | Onboarding, call details, manual entry, settings, later overviews and planning | Def leaders mostly, members sometimes |

## Data model

Every record belongs to a group, and a group belongs to one gameworld. That single rule is what lets the tool serve many alliances later, so apply it from the first migration.

| Entity | What it holds | Notes |
| --- | --- | --- |
| Gameworld | Server address, speed, start date | One per Travian server |
| Map village | Coordinates, name, owner, alliance, population | Imported from the gameworld's public map export. Verify the export's address and format in phase 0 |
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
| Troop snapshot | Units per village at a point in time | Added in phase 2 |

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
- The extension is paired only for a user who is in a group. Outside every group there is nowhere for a capture to go, so no token is given.

## Phase 0: Foundations

Phase 0 ends when a blank version of every part runs end to end and the open decisions below are settled.

Status: complete on 2026-12-03. Error reporting, backups and the two rally point samples moved to phase 1, under Carried over from phase 0.

Owner tasks, not for the agent:

- [ ] Ask Travian Customer Services whether a read-only extension as described in Hard constraints is allowed, and record the answer in this doc.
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

Status on 2026-12-07: calls made by hand work from start to finish. A member creates a call in the web UI, the bot posts it and keeps the message current, members answer and log sent troops from Discord or the web UI, and the call closes at landing time. Troops a member sends are read from their rally point, when they send that page with the extension, and counted on the call as verified. Not built yet: the parser for incoming attacks and the drafts made from them.

### Carried over from phase 0

Owner tasks:

- [ ] Save a rally point page showing an incoming attack. The parser for attacks cannot be written without it.
- [x] Save a rally point page showing an outgoing reinforcement.
- [ ] Turn on server backups before the alliance runs real calls.

Agent tasks:

- [ ] Set up error reporting with Sentry before members use the tool.
- [ ] Add a nightly database dump to storage off the server, together with the backups.

### Getting the extension to members

Starts once Travian support has said that an extension which reads a page on the player's press is allowed. Members cannot be asked to load a folder in developer mode, and an extension installed that way gets no updates, so a parser fix would never reach them.

Owner tasks:

- [ ] Get a domain for Testudo and add it as a redirect in the Discord developer portal. The extension is built for one address and the store listing needs a privacy policy on it, so this comes first. The temporary address is also blocked by at least one internet provider's DNS.
- [ ] Open a Chrome Web Store developer account and a Firefox add-on account.
- [x] Keep Travian support's written answer on file. It is quoted under Hard constraints.
- [ ] Get Travian support's answer on reading a page when the player presses a button, and add it there.

Agent tasks:

- [ ] Move the server and the extension to the domain.
- [ ] Write the privacy policy page: what the extension reads, where it goes, who sees it.
- [ ] Write the listing texts and the reasons for each permission. The extension reads a page only when the player presses Send and sends nothing to Travian.
- [ ] Chrome, and with it Edge and the other Chromium browsers: an unlisted Web Store listing, installed from a link on the onboarding page.
- [ ] Firefox: a build signed by Mozilla and distributed from Testudo itself, without a listing.
- [ ] Submit about a week before members are to start, since a review can take days or come back with questions.

The listings stay unlisted until phase 5.

Saved game pages hold the owner's account details and stay out of the repository. The tests against them run only where the pages exist locally, so anonymise a set and commit it if continuous integration should cover real pages.

### The loop

1. A member opens their rally point and presses Send in the extension. The extension reads the incoming attacks and sends them to the backend.
2. The backend creates a draft call per attacked village, grouping all attacks on that village.
3. The attacked member or a def leader confirms the draft and sets how much defense is needed.
4. The bot posts the call in the group's def channel with target, landing time, amount needed and progress.
5. Members click "I'm sending" on the Discord message, then send troops in the game.
6. The sender presses Send on their rally point, the extension reads the outgoing reinforcement and the backend adds it to the call.
7. The bot edits the same message as progress changes.
8. The call closes when the attack lands or when someone cancels it. A filled call stays open until then, because troops already on their way still need recording.

### Scope

Extension, for Chrome and Firefox:

- Parse the rally point's incoming attacks and outgoing reinforcements, and the village list with the number of attacks on their way to each village.
- A popup with the connection state, a Send this page button, what came of the last press, and the last sync time. No other interface, and nothing in the game page.
- Report a parser that cannot read a page: which parser, the page's path, the name of the error and the extension's version, which is the version of the parsers built into it. Nothing from the page itself. The owner sees the reports, counted, on the settings page.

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

- Onboarding: sign in with Discord, install the extension, see it connect.
- An owner-only page for granting and removing the right to create groups.
- Group creation: an admin adds the bot to their Discord server, then picks that server, the gameworld, and the def channel. Roles are given afterwards, on the group's settings page.
- A dashboard per group as the main page, with a group selector at the top: the drafts and open calls, and the alliance's status (members, synced accounts, how much of the alliance on the map is synced). Only def leaders and admins get the status, and only while a player of the alliance is still missing.
- A settings page per group for its admins: the group's alliance, the def channel, how near a defender must be to be pinged, who has which role and who is a defender.
- On the dashboard, the villages under attack: those whose attack count, read from the game's village list on every page a member sends, was above zero within the last day, each with how old that reading is and a link to call for defense or to the call already out.
- On the dashboard, a member's own readiness as shields: the extension connected, and everything it reads for their accounts less than 24 hours old. Each new kind of capture adds a shield.
- A page per call showing who sent what.
- A form to create a call by hand from coordinates, landing time and amount.
- A way to add a reinforcement by hand, marked as unverified.

### Rules for this phase

- **Never post a call automatically.** Most incoming attacks in Travian are fakes, so a person always confirms a draft.
- **A call made by hand is posted at once.** The person making it is the confirmation, so only calls from captured attacks start as drafts. Any member of the group can make one, for any coordinates.
- **One call in progress per village.** Sent troops are matched to a call by their destination, so a second call for the same village is refused until the first has closed.
- **The caller can cancel too.** Besides the attacked member, def leaders and admins.
- **Manual entry is a fallback.** Members on phones may have no extension, so hand-entered reinforcements are allowed and shown as unverified.
- **One unit for amounts.** Express defense needed and sent as crop upkeep of the troops, with a free-text note. Infantry and cavalry defense values come in phase 2.

### Acceptance criteria

- A new member gets from a Discord link to a connected extension in under 2 minutes without written instructions.
- An incoming attack appears as a draft within 10 seconds of the member sending their rally point.
- Sending the same attack again never creates a second draft.
- A reinforcement sent with the extension updates the call's Discord message within 10 seconds.
- Opening game pages without pressing Send sends nothing, which a test checks.
- A call closes on its own at landing time and its message shows the final result.
- Only the attacked member, def leaders and admins can confirm or cancel a call.
- Every parser has tests that run against saved game pages.
- When a parser fails, the extension reports the page type and parser version to the backend, and the member sees nothing break.

### Out of scope

- Travel times and "who can arrive in time".
- Troop counts and alliance overviews.
- Offense planning.
- Translations, self-service signup for other alliances and payments.

## Phase 2: Smarter defense

Phase 2 makes the tool do the thinking a def leader does by hand: who has troops, who can arrive in time, and whether the village can feed them.

Start this phase only after the alliance has run real def calls through phase 1 and the owner has collected their feedback.

### Scope

- Sync troop counts per village from the game pages that show them.
- Calculate travel time from each member's villages to the target, using distance, unit speed and gameworld speed.
- Show on each call which members can arrive before landing time and with how much defense.
- Ping only those members in Discord, not the whole channel.
- Express needs and progress as infantry defense and cavalry defense.
- Confirm arrival from the defended member's rally point, so sent and arrived are tracked separately.
- Warn when the reinforcements' upkeep exceeds what the defended village can feed.
- Remind members whose troop data is older than a set age, by Discord DM, at most once a day.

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
| 3. Alliance view | Leaders see the alliance at a glance | Troop and village overview with filters, permissions from the group's roles, export to CSV | A def leader answers "how much defense do we have near these coordinates" in under 30 seconds |
| 4. Offense | Plan and run attack operations | Target and wave planner, send-time calculation, personal reminders by Discord DM | An operation with 10 attackers runs with no spreadsheet |
| 5. Open up | Other alliances can use the tool | Self-service group creation, translations, public store listings, privacy policy, a plan for hosting costs | A second alliance sets up with no help from the owner |

Phase 5 keeps syncing free. If the tool needs income, charge for something else.

## Open decisions

Settled with the owner on 2026-12-03, except where marked pending.

| Decision | Choice | Reason |
| --- | --- | --- |
| Where pages are parsed | In the extension, sending structured data only | Raw game pages never leave the browser, which is easier for members to trust |
| Fixing parsers quickly | Keep page selectors in a config file the extension downloads from the backend | Store reviews can delay extension updates by days. Check each store's policy on remote configuration first |
| Language and runtime | TypeScript for every part, on Node with pnpm workspaces | One language for a solo developer, and parsers shared between extension and tests |
| Backend | One Hono service that also runs the bot with discord.js | One deployable. Small typed router with little to maintain |
| Database | One Postgres database, accessed with Drizzle | Schema in TypeScript with generated SQL migrations |
| Web UI | React and Vite single-page app, served by the backend | No second server |
| Extension tooling | WXT | Chrome and Firefox builds from one source |
| Sign-in | Discord only | Every member is assumed to have Discord. Roles and button clicks need the Discord identity anyway |
| Hosting | One Hetzner VPS running Docker Compose, with Postgres on the same server. Backups start in phase 1 | Cheapest at one-alliance scale. Move to managed Postgres later |
| Error reporting | Sentry for backend and web UI, set up in phase 1 | Parser failures from the extension go to the tool's own backend |
| Extension distribution before phase 5 | Unlisted store listings shared by link | Members install normally and get updates without a public launch |
| Data retention | Delete a gameworld's data 30 days after it ends | Limits what is held and what can leak |
| Product name | Testudo | Needed before store listings and the Discord application |
| Travian's answer on the extension | Reading pages by itself is prohibited, recorded 2026-12-07. Reading on a press: pending | Blocks giving the extension to members |

## Risks

| Risk | How the plan handles it |
| --- | --- |
| Travian changes its page markup and parsers break | Parser tests on saved pages, failure reports from the extension, selectors updatable without a store release |
| Travian objects to the extension | Read-only design, automated network test, written answer from Customer Services before rollout, manual entry as a fallback |
| Members play on phones without the extension | Hand-entered reinforcements and hand-created calls work from the web UI and Discord |
| Fake attacks flood the def channel | Drafts are never posted without a person confirming |
| Members distrust sharing troop data | Clear "who can see this" on every screen, roles given by the group's admins, short data retention |
| A spy joins the group | Admins can remove a member and revoke their extension connection at once. An audit log records who viewed overviews |
| Scope grows before defense works | Each phase has an out of scope list. Phase 2 does not start until real calls have run on phase 1 |

## Sources

- [Travian: Legends game rules](https://travian.com/gamerules)
- [How can I remove a bot or script from my browser? (Travian support)](https://support.travian.com/en/articles/122-how-can-i-remove-a-bot-script-from-my-browser)
- [Travco (beta) extension, Chrome Web Store](https://chrome.google.com/webstore/detail/travco-beta/kfifhgicpgnncpabikgmnbdifjhcjgkf)
