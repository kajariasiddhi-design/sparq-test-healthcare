# Recalling pillars, stories and evaluations: build plan

Status: **planned, not built in the app.** The n8n change that stores the selected world is written and
tested (`n8n-setup/pillar-world/README.md`). The `load_session` route and all app code are still to do.

**Updated 1 Dec: recall is read-only.** It exists so the existing-clients module can show everything a past
session produced. It is *not* for carrying on generating from a recalled response. So the data layer
(`load_session` + `fetchSessionRecords` + `rebuildSessionOutputs`) stays as planned. Where and how the result is
shown will be decided with that module, and may not be the main app's pillar/story screens described in §2.

## Goal

When a past response is loaded, bring back everything the session produced, not just the form, positioning
and worlds:

- the pillars, as last saved
- **every** story set that was generated, under its pillar, with the world it was built on
- the evaluations, attached to the stories they graded

No Airtable columns change. Storyboards, the brand manual and stories ticked for export are out of scope and
come with those stages.

## How it works today (for reference)

- **One row per n8n run.** `Set <Category> Values` first writes the form, Action, Datetime, Salesperson and
  **App Session ID** to a new row keyed on Execution ID. The agent's output (Positioning, Pillars, Story) is
  then upserted onto **the same row**.
- **Some saves update the whole session.** Positioning edits, Worlds and World Preferences/Remarks are upserted
  on App Session ID with "update all matches", so they're copied onto every row of the session. Each time
  they're saved, the previous value is overwritten.
- **Load reads one row.** Search lists `generate_description` rows. Load fetches one row by Execution ID and
  then takes over its App Session ID. Anything the next account generates is saved under that same session.

## 1. n8n changes

### 1a. Saved pillars: not needed (decided 1 Dec)

`Set Saved Pillars` writes only `Execution ID` and `Pillar Preferences`, so saved-pillar rows can't be found by
session. **This is left as it is.** Which pillars were used is already clear from the stories: every story in
the Story column carries its `pillar_id`.

The cost:
- **Edited pillar text.** A pillar edited before generating stories comes back with its generated text.
- **"Recommended" badges.** They don't come back, but can be re-run with Analyze.

### 1b. Set Pillars: store the selected world

Already written up: `n8n-setup/pillar-world/README.md`. It saves `selected_world: {id, title}` inside each pillar
in the Pillars column.

### 1c. New read-only route: `load_session`

The name must contain neither "save" nor "generate", because Switch2 routes on those words.

```
Switch2 ── new rule: action equals "load_session"
   └─ Session Records Switch (by form_data.category, same rules as Output Data Switch6)
        ├─ Search FMCG session rows        ┐
        ├─ Search Industrial session rows  │  Airtable "search", same base/table as the existing
        ├─ Search Lifestyle session rows   │  "Search <Category> records" nodes,
        ├─ Search Retail session rows      │  filter: {App Session ID} = '<session_id>'
        └─ Search Healthcare session rows  ┘  "Always Output Data" on, so an empty result still answers
             └─ Shape Session Records (Code)
                  └─ Respond to Webhook (JSON)
```

- **Shape Session Records** keeps only Action, Execution ID, Datetime, Salesperson, Brand Name, Pillars,
  Pillar Preferences, Story and Evaluations. It drops the full form on every row, which keeps the reply small.
  It sorts by Execution ID (oldest first) and returns `{ records: [...] }`.
- **Delivered as** a paste-ready node file plus README in `n8n-setup/session-recall/`, prefilled with the base
  and table IDs from the 11 Nov test workflow. Check them against the live workflow, re-select the Airtable
  credential, and add the route to every workflow the app points at (test and live).
- **The session ID is cleaned** (quotes stripped) before it goes into the formula.

## 2. App changes

| File | Change |
|---|---|
| `constants.ts` | `WEBHOOK_ACTIONS.LOAD_SESSION = 'load_session'`; `canRecallSessionOutputs(accessLevel)`, returning `true` for everyone for now. This is the one place to restrict it later. |
| `utils/sessionRecall.ts` (new) | `fetchSessionRecords(url, sessionId, category)`: a plain fetch, so a failure never raises the app-wide error banner or cancels other requests. `rebuildSessionOutputs(records, worlds)`: a pure function that turns rows into pillars with story sets and evaluations (rules in §3). |
| `utils.ts` | `normalizePillars(raw)`: the rename / drop Self-actualisation / keep 4 logic, moved out of `handleGeneratePillars` unchanged, so recalled pillars look like generated ones. |
| `types.ts` | Optional `recall` info on `Story` (set number, saved date, salesperson, world title, "graded"); optional `builtOnWorld` on `AdPillar`. Display only, never sent to agents. The evaluation whitelist already keeps such fields out of graded scripts. |
| `App.tsx` → `loadFullSubmission` | After today's load finishes and the session ID is taken over: if allowed, fetch the session rows, rebuild, and replace the pillars. The notification gains "· 4 pillars, 3 story sets, 2 evaluations restored". If the route is missing or fails, the load stays exactly as today, with a small "Couldn't restore pillars and stories" note. |
| `components/AdCreative.tsx` | Inside a pillar's story tab, a thin heading above each recalled set, e.g. *Set 2 · 14 Nov · Yogesh · built on The Traditional Kitchen · graded*. On the pillar card: *Built on: The Traditional Kitchen*. No other layout changes. |
| `components/StoryEvaluations.tsx` | No change. Evaluations are rebuilt in the same shape, including the graded-script fingerprint, so "Edited since grading" keeps working. |

## 3. Rebuild rules

The rows of one session are sorted by Execution ID, which goes up over time.

1. **Pillar runs** are rows with a Pillars value (`generate_pillars`).
   - **Which pillars are shown:** the latest run, normalised.
   - **Its world:** `selected_world.title` if stored. Otherwise the session's world whose text best matches
     the pillars' `hook_world_snapshot`, but only when it's a clear winner (best score at least 1.5× the
     next). Otherwise no world is shown. On the export data this gave a clear winner in 92 of 99 runs.
2. **Pillars used:** a pillar counts as used if it has a story set. The session's search can't find
   saved-pillar rows, so there are no edits or flags to lay over. The only exception is older sessions whose
   description row still has Pillar Preferences, where today's load already reads them.
3. **Story sets** are rows with Story and no Evaluations (`generate_story`).
   - **Grouping:** stories are grouped by their `pillar_id`. The names are mapped the same way as pillars
     (Physiological → Basic Needs, etc.).
   - **Pillar run:** each set belongs to the latest pillar run before it, which gives the set its world.
4. **Evaluation rows** each hold, for one pillar, the stories exactly as graded (edits and freestyle stories
   included) plus the grades.
   - **Which set it updates:** the latest story set of that pillar made before the evaluation.
   - **Stories:** that set's stories become the graded versions, which are its latest saved version.
     "View original" shows the generated version, matched by position or content.
   - **Grades:** attached to each story.
   - **Several evaluations of one set:** the newest wins.
   - **An evaluation with no earlier set:** it becomes a set of its own.
5. **Showing the sets:** every set appears under its pillar, oldest first. A set from an older pillar run still
   appears under the same pillar name, with that run's world in its heading.
6. **Version history:** story versions were never saved. Each story comes back in its latest saved version
   (graded, or else as generated) plus its original.

## 4. Decisions for you

1. **Several sets for one pillar:** every set must show (decided). Stacked with set headings, or the latest
   with a "previous sets" switch, is decided with the existing-clients module's layout.
2. ~~Generating stories again on a recalled pillar~~: not applicable, recall is read-only.
3. ~~Re-evaluate on a recalled pillar~~: not applicable, recall is read-only.
4. **Access:** to be decided later. Keep it behind one switch.

## 5. Order of work

1. You: n8n 1b and 1c in the test workflow.
2. Me: app changes, built against the test workflow.
3. Test:
   - `rebuildSessionOutputs` is checked against rows from your Airtable exports;
   - in the app: load a session that has two pillars with stories and one evaluation, and check every set,
     world label and grade;
   - load an old session (no Evaluations) and confirm it degrades cleanly;
   - with the route switched off, confirm the load behaves exactly as today.
4. You: repeat 1b and 1c in the live workflow when it goes to the client.

## 5b. Older data (checked 2 Dec against the Aug–Oct Airtable exports)

**Fetching is safe.** `load_session` returns raw rows whatever their format.
- **Session IDs:** every row holding Pillars or Story has an App Session ID.
- **Parsing:** every real value parses with `robustJsonParse`: 98 Story, 100 Pillars, 57 Pillar Preferences,
  171 World Preferences. The only failures were a header row repeated inside the Industrial export.

**The rebuild must handle older formats** that predate this work:

| Seen in old rows | How the rebuild handles it |
|---|---|
| `selected_world` missing in Pillars | Optional. Fall back to the snapshot match, then to "no world". |
| No Evaluations column / value | Optional. The set shows without grades. |
| Story tagged `"P2 - Safety"`, `"P1 - Physiological"`, `"P4 - Esteem"` | Map Maslow names: Physiological → Basic Needs, Safety → Trust, Belonging → Connection, Esteem → Pride. |
| Story tagged only `"P1"`…`"P4"` | Map by position, in the same order. |
| Story tagged `pillar_title` (21 rows, e.g. "Namma Veetu Snacks") instead of `pillar_id` | Match against the titles in the session's pillar runs. If none match, show the set under "Other stories" with its title. |
| Story tagged with an old free name, e.g. `heirloom_emotional` | Same as above: match a pillar name if possible, else "Other stories". |
| Story copied onto `generate_description` rows (11 values, from when saves updated the whole session) | Remove repeats: identical sets within a session show once (2 exact repeats found). |
| Pillar Preferences on non-save rows | Already read by today's load. Not needed for the rebuild. |
| Blank Action | Classify rows by which columns they hold, not by Action. |

**Rule:** each row is parsed on its own. A row that can't be read is skipped and counted ("1 record couldn't
be read"). One bad row never stops the rest from showing, and no story set is dropped for an unknown tag.

**Ordering: by Datetime, then Execution ID.** Execution IDs are only in order within one n8n instance.
- **More than one instance per base.** The testing instances are not `qcn8n`. The exports show at least two
  instances writing to the same bases already: FMCG March has IDs 7–133 next to 9,000+, and June has
  3134–3177 next to 9,800s.
- **The sort:** order a session's rows by Datetime (minute precision) and break ties by Execution ID. If `S no`
  is an Airtable autonumber, use it instead; it's in creation order whatever the instance.

**Scope (confirmed 2 Dec):** the instances sharing bases are Siddhi's testing instances, writing to Siddhi's
own **test** bases. The client's live setup (`qcn8n`, the client's bases) isn't affected. With one instance per
base there, Execution IDs stay in order. Datetime ordering works in both places, so recall uses it everywhere.

**Overwrite risk (existing, not caused by recall; test bases only).** `Record … Inputs` upserts on Execution ID alone. Once the
lower-numbered instance reaches IDs the other has used, it **overwrites those old rows**. No duplicate IDs yet
in the exports. Options, none needing a new column:
*Decided 2 Dec: no duplicate workflow. Testing uses the existing workflow, so this module adds no new
instance. The overlap between the existing test instances remains, and is accepted for now.*

1. **Separate bases:** each test workflow writes to its own copy of the bases. Reading
   past responses (`search_discussions`, `load_discussion`, `load_session`) can still point at the original bases.
2. **Prefix the Execution ID per instance**, e.g. `ec-1234`. The app treats it as text, so nothing breaks.
   Old rows stay numeric.
3. **Match on Execution ID + App Session ID.** This needs App Session ID added to Set Pillars, Set Story and the
   other Set nodes that feed the upsert.

**Test set:** run `rebuildSessionOutputs` over every session in the five exports. Pass means no exceptions,
no story sets lost, and a count of sets under "Other stories".

## 6. What won't come back

- story edits, updates and translations not followed by an evaluation
- edited pillar text and "recommended" badges (saved-pillar rows aren't linked to the session)
- older story versions
- the world for pillar runs where the snapshot match isn't clear and no `selected_world` was stored
- storyboards, brand manual and export ticks (later stages)
