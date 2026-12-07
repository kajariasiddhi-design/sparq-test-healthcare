# Existing clients module: context for a new chat

Written 1 Dec 2026 at the end of the chat that planned the data recall in the `sparq-test-healthcare-main` folder.
Read this first. `CLAUDE.md` covers the app in general.

## 1. What this folder is

- **A separate copy of the SparQ app** (`sparq-test-healthcare-main`, which is the live SparQ app incl.
  Healthcare), made on 1 Dec to build the **existing clients module** without mixing it into the live app.
  Siddhi will give the module's context in the new chat.
- **Copied exactly:** last commit `1dc3b03` ("Save story evaluations to Airtable through n8n") plus the
  uncommitted brand manual work (`BrandManual.tsx`, `brandManualDeck.ts`, `brandPrism.ts`, `api.ts`,
  `package.json`) and the recall notes.
- **Removed 4 Dec:** the brand manual and the storyboard deck (with mood boards) are no longer in this copy.
  Both are kept in `archive/` with restore steps.
- **Git:** full history, **no remote**. A separate GitHub repo comes later. Work on local files only for now.
- **n8n: no duplicate (decided 2 Dec).** This folder is tested against the **existing** n8n workflow, the same
  one the original app uses, which writes to Siddhi's own test Airtable bases. Any n8n change for this module
  goes into that shared workflow. So it must be **additive**: a new route, or a new key inside an existing
  value. Never change what the existing app sends or receives. `.env.local` is blocked from being read; don't
  try.
- **Dev server:** port 3000, the same as the original, so don't run both at once.

## 2. How Siddhi likes to work (carried over from the old folder's notes)

- **Commits:** no `Co-Authored-By: Claude` line in commits or PRs. Only Siddhi shows as the author.
- **Prompts:** paste every agent prompt you write or change **in full in the chat reply**, not only as a file
  link.
- **Generation prompts:** don't edit them in ways that change story output. Fix logging or format *after* the
  agent runs instead.
- **Before coding:** when Siddhi asks for options, explain what's possible first and change nothing until
  Siddhi picks.
- **Evaluations:** these run in the app (direct OpenRouter, `utils/evaluation.ts`), not in n8n. Each run is
  saved to Airtable via n8n action `save_evaluation`.

## 3. Data recall: what it is and where it stands

**Why.** The existing clients module needs to show **everything a past session produced**: form, positioning,
worlds, pillars, **every** story set and the evaluations. It is **read-only**: nothing is generated from a
recalled response.

**Status:**
- **Plan written:** `docs/session-recall-plan.md`, updated with the read-only decision.
- **n8n change to store the selected world** inside each pillar: written and tested in Node against a real
  pillar output, see `n8n-setup/pillar-world/README.md`. Ask Siddhi whether it's been added to the existing
  workflow.
- **Not built:** the `load_session` n8n route and all app code (`fetchSessionRecords`,
  `rebuildSessionOutputs`, display).

### How Airtable is filled (checked against the 11 Nov workflow export and the Airtable CSV exports)

- **Bases.** There is one base per category: FMCG, Industrial, Lifestyle, Organised Retail, Healthcare. All
  app calls go to one n8n webhook as `{ action, form_data, session_id }`.
- **One row per n8n run, keyed on Execution ID.** `Set <Category> Values` writes the form, Action, Datetime,
  Salesperson and App Session ID. The agent's output is then upserted onto the same row:
  - Positioning (`generate_description`)
  - Pillars (`generate_pillars`)
  - Story (`generate_story`)
- **Session-wide saves.** "Record … Updates" upserts on **App Session ID** with "update all matches". Positioning
  edits, Worlds, World Preferences and World Remarks are copied onto **every row of the session** and
  overwritten on each save. Only the latest worlds survive.
- **Saved-pillar rows (`save_pillars`)** have only Execution ID and Pillar Preferences: no session, action or
  brand. They can't be found by session. **Decided: leave it.** Stories carry their pillar, so the pillars used
  are known. The cost: edited pillar text and "recommended" badges don't come back.
- **Evaluation rows (`save_evaluation`)** have Action, Datetime, App Session ID, Brand Name, Story (the stories
  exactly as graded, edits and freestyle stories included) and Evaluations (grades, one per story, same order,
  each with `pillar`). They have no Salesperson.

### Column formats

- **Story:** `{"output":{"brand_name":"…","stories":[{"pillar_id":"Trust","genre":"emotional","overview":"…","story":"…","ending_moment":"…","tagline":"…"}, …]}}`.
  Every story carries its `pillar_id`.
- **Pillars:** `[{"pillar_id":"Basic Needs","hook_world_snapshot":"…","functional_problem_source":"…","life_problem":"…"}, …]`.
  After the pillar-world change, each pillar also has `"selected_world":{"id":"…","title":"…"}`, or `null` if
  no world card was selected.
- **`hook_world_snapshot`** is the Pillar Agent's own rewording of the selected world, not its title. For older
  rows, the world is found by matching this text against the session's worlds. On the exports, one world was a
  clear winner in 92 of 99 pillar runs.
- **JSON columns can be slightly broken** by Airtable/n8n. Parse them with `robustJsonParse` (`App.tsx`).

### How Load Past Responses works today

1. **Search (`search_discussions`).** Rows are filtered by Salesperson (and date if given), limited to
   `generate_description` rows and sorted newest first.
2. **Load (`load_discussion`).** One row is fetched by Execution ID. The app restores the form, positioning,
   worlds and rankings, and pillar preferences if present, then **takes over that row's App Session ID**.
   Anything another account generates afterwards is saved under the same session.
3. **Nothing else is fetched.** Pillar, story and evaluation rows are never read.
4. **One session ≈ one brand.** In the exports, 107 of 111 sessions had one brand, 3 had renamed variants and
   1 had two different brands. 32 sessions had more than one description row.

### The recall design (details in the plan)

**n8n: new read-only route `load_session`.**
- **Route:** Switch2 rule "action equals load_session" (the name must not contain "save" or "generate") →
  category switch → five Airtable searches with `{App Session ID} = '<id>'` and "Always Output Data" → a Code
  node → Respond.
- **The Code node** keeps only Action, Execution ID, Datetime, Salesperson, Brand Name, Pillars, Pillar
  Preferences, Story and Evaluations. It sorts by Execution ID (oldest first) and returns `{records:[…]}`.
- **Base and table IDs** from the 11 Nov test workflow (check them against the existing workflow):

| Category | Base | Table |
|---|---|---|
| FMCG | appBQVbV0I9I09Yvp | tbliqV1gWiq8fhPvS |
| Industrial | appdFaSujrFqFNvLJ | tblgeYmiMh9tXGHkP |
| Lifestyle | app8ANmHGoSTypsYp | tbl5tp5dWb3H9gsFs |
| Organised Retail | appRKHpUWRREFyjnx | tbllG8gRV7XhlgHli |
| Healthcare | appWn2KldCoX59RYd | tblthKAElEF9JT3vy |

**Rebuild rules.** Rows are sorted by Execution ID, which goes up over time.
1. **Pillars shown:** the latest pillar run, normalised like generated pillars (rename / drop
   Self-actualisation / keep 4). The normalising logic lives inline in `handleGeneratePillars` (`App.tsx`).
   - **Its world:** `selected_world.title`, or a clear snapshot match, or none.
2. **Story sets:** each `generate_story` row is a set, grouped by `pillar_id`. It belongs to the latest pillar
   run before it, which gives it its world.
3. **Evaluation rows:** each updates the latest set of its pillar made before it.
   - **Stories:** that set's stories become the graded versions, its latest saved version, with "original" =
     as generated.
   - **Grades:** attached in the `StoryEvaluation` shape (`types.ts`), with `gradedScript` =
     `scriptFingerprint(...)`.
   - **Several evaluations of one set:** the newest wins.
4. **Every set shows.** Stacked or latest-plus-switch is decided with the module's layout.

**What can never come back:**
- story edits, updates and translations not followed by an evaluation
- story version history
- edited pillar text and recommended badges
- selected world for old pillar runs with no clear match
- storyboards, brand manual and export ticks (columns to be added when those stages go to the client)

## 4. Useful files outside this folder (Siddhi's Downloads)

These are real data. Read them for analysis only; never publish or send them anywhere.

- **`Sparq-test_healthcare (1).json`:** the 11 Nov n8n workflow export (test webhook
  `sparq-healthcare-test`).
- **Airtable exports, Aug–Oct:** `FMCG-Grid view.csv`, `Industrial-Grid view.csv`, `Lifestyle-Grid view.csv`,
  `Organised Retail-Grid view.csv`, `Imported table-Grid view.csv`. They're older than the current workflow
  but show the real row shapes.
- **On Windows, run Python with `-I`** and `sys.stdout.reconfigure(encoding='utf-8')`. The data has non-ASCII
  text.
