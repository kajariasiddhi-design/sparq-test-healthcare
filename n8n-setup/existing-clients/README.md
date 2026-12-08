# Existing clients (repeat campaigns): n8n setup

Written 2 Dec 2026. Last updated 8 Dec: both lists use one search, the two Start/Continue buttons are gone,
salespeople can open their past repeat campaigns, and there's a scenario guide. Built from the
**11 Nov workflow export** (`Sparq-test_healthcare (1).json`). Check node names and base/table IDs against the
workflow you're editing before pasting.

Everything here is **additive**. The existing app never sends these actions or keys, so nothing it sends or
receives changes. The only edits to existing nodes are one new rule each on `Switch2`, `Switch` and
`Generate Switch`, plus three new fields on each `Set <Category> Values`. Each rule matches only a new action
name, and the existing app never sends the new fields' keys.

## How it works

- Every repeat campaign (2nd, 3rd, 10th…) runs under a **new App Session ID**. Older campaigns' rows are never
  written to.
- Its brand description row is tagged **Action = `generate_description_repeat_client`**, whether the
  description was kept or generated again.
- **Both lists use `search_clients`** (A). Each list's filter and search box run in the app on its results:
  - **Load Past Responses** shows **New** rows only (no repeat campaigns, no filter buttons). It sits under
    New client on the front page, and in a new client's form header. It's hidden during a repeat campaign.
  - **Existing client** opens the same list with an **All / Repeat / New** filter. Repeat rows carry a
    "Repeat campaign" tag; New rows carry none.
- What each account sees in the Existing client list:

  | | Opens on | New row | Repeat row |
  |---|---|---|---|
  | **Salespeople** (world access) | All | "Open this client": starts a repeat campaign | Two buttons: "Open this campaign" (review view, same session) and "Start a new campaign from it" |
  | **Script accounts** (pillar or story access, e.g. Krithika Narayanan; built as access level ≠ world only) | Repeat | "Open this client": starts a repeat campaign | "Open this client": review view, same session |

- **Review view**: opening a repeat campaign shows what the salesperson answered (read-only) and the form,
  with the questions they marked as changed highlighted. The form stays editable. Regenerating the brand
  description there still uses the repeat tag, without the three "what changed" columns (D).
- A 3rd campaign starts from the 2nd: "Start a new campaign from it" (or a script account opening it from
  New) brings back the 2nd campaign's description, answers and worlds under another new session.

## The salesperson's flow

**Nothing is sent until both questions are answered**, so the one brand description row already holds the final
form, the final ad objectives and what changed.

1. **Brand description from the last campaign** shows, with "View the form filled last time" (read-only, folds
   away). **Has anything changed in your brand?** Either "Brand remains the same", or one or more changes ticked:
   target audience, promise of the brand, Others. For Others, a "Changed" tick sits next to each form question.
   With a change, the full form opens at the matching questions, and "Continue to ad objectives" sits at its end.
   If no description was saved last time, "Brand remains the same" can't be picked.
2. **Change in ad objectives?** The form's objective questions show, locked unless "Yes". Once answered, the
   form's last section shows under them (salesperson details, customer ID; pack images only when the brand
   changed).
3. **Brand remains the same**: "Go to Worlds Stage" sends the call with `keep_positioning: "yes"`, then the old
   worlds show.
   **Brand changed**: "Generate Description" sends the call with `keep_positioning: "no"` (pack images
   included). The new description shows under it, then "Go to Worlds Stage" opens the old worlds. Both
   cases show the old worlds unranked, with the recommendation. The salesperson ranks them, can add a custom world
   or regenerate, and presses Save Rankings.

A collapsible **"Not sure what to do?"** card at the top of the flow lists five client situations and their
steps. It stays folded until the salesperson opens it. It's app-only text (5 languages), no n8n.

| Situation | Steps |
|---|---|
| Just a fresh creative | Brand remains the same → Ad objectives: No → Go to Worlds Stage |
| Same brand, new ad objectives | Brand remains the same → Ad objectives: Yes, edit them → Go to Worlds Stage |
| Brand changed, same ad objectives | Tick what changed → edit the highlighted questions → Ad objectives: No → upload pictures if any → Generate Description → Go to Worlds Stage |
| Brand and ad objectives both changed | Tick what changed → edit the highlighted questions → Ad objectives: Yes, edit them → upload pictures if any → Generate Description → Go to Worlds Stage |
| Same characters as the last campaign | At the Worlds stage, write it in "Optional Remarks" before saving the rankings |

"Optional Remarks" is the existing box: it goes out as `optional_remarks` with `save_worlds` and lands in the
**World Remarks** column. It's a note for the team only. No world, pillar or story agent reads it (decided 8 Dec;
using it in generation is for a later stage).

## What the app sends

| Action | When | n8n change |
|---|---|---|
| `search_clients` | "Find Responses" in Load Past Responses and in the Existing client list. `repeat_only` is no longer sent (since 7 Dec) | **New route** (A) |
| `generate_description_repeat_client` + `keep_positioning: "no"` | "Generate Description" (brand changed), and any regenerate in a repeat campaign | **New Generate Switch rule** (B) |
| `generate_description_repeat_client` + `keep_positioning: "yes"` | "Go to Worlds Stage" when the brand remains the same | None: no rule matches, no agent runs (B) |
| `save_edits_positioning` | Straight after the `keep_positioning: "yes"` call, with the old description as `edited` | None, existing route |
| `save_repeat_worlds` | With **Save Rankings**, before `save_worlds`, when the old worlds are still the ones on screen | **New rule + one Set node** (C) |

`keep_positioning` is only read by the Generate Switch rule. It is not a column and is not written to Airtable.

## A. `search_clients`: the search behind both lists

A copy of the Load Past Responses search with a different filter. The original `Filter for Positionings` (behind
`search_discussions`) is **not touched**, so the existing app's Load Past Responses is unchanged.

1. Paste `search-clients-nodes.json` onto the canvas. It holds 12 nodes: `Clients Category Switch` → five
   `Search <Category> clients` → `If Client Date Exists` → `Filter Clients by Date` →
   `Filter for Client Positionings` → `Sort Clients` → `Shape Client Results` → `Respond Clients`.
2. In `Switch2`, add a rule: `{{ $json.body.action }}` **equals** `search_clients`. Connect its new output to
   `Clients Category Switch`.
3. On the five `Search <Category> clients` nodes, re-select the Airtable credential. The base and table are
   copied from the 11 Nov export (test bases); on another workflow, use that workflow's own:

   | Category | Base | Table |
   |---|---|---|
   | FMCG | appBQVbV0I9I09Yvp | tbliqV1gWiq8fhPvS |
   | Industrial | appdFaSujrFqFNvLJ | tblgeYmiMh9tXGHkP |
   | Lifestyle | app8ANmHGoSTypsYp | tbl5tp5dWb3H9gsFs |
   | Organised Retail | appRKHpUWRREFyjnx | tbllG8gRV7XhlgHli |
   | Healthcare | appWn2KldCoX59RYd | tblthKAElEF9JT3vy |

`Filter for Client Positionings` keeps a row when **either** is true:
1. `{{ $json.Action }}` equals `generate_description_repeat_client` (every repeat campaign), or
2. `{{ $('Webhook').item.json.body.form_data.repeat_only !== true && ($json.Action === 'generate_description' || !$json.Action) }}`
   is true (the rows today's search shows). The app no longer sends `repeat_only`, so this is always on; the
   check can stay. "Blank" also covers a row where Airtable leaves the Action field out. On another workflow,
   make condition 2 let through the same rows as that workflow's own `Filter for Positionings`.

Two things differ from Code4 in `Shape Client Results`:
- It also returns `action`, so the app can tell repeat campaigns from new entries.
- It falls back to `Updated Positioning` when `Positioning` is empty, which is the case when the description was
  kept.

## B. `generate_description_repeat_client`: one new Generate Switch rule

The action contains "generate", so it takes the path every `generate_*` action already takes: `Switch2`
("contains generate") → `Input Data Switch` → `Set <Category> Values` → `Record <Category> Inputs`. That writes a
full row with **Action = `generate_description_repeat_client`**. The Record nodes have **typecast** on, so
Airtable adds the new value to the Action single-select by itself.

The same item reaches `<Category> Agent Setup` → `Generate Switch`. Today's rules use **equals**, so none
matches the new action. Add one rule so a changed brand runs the positioning agent:

1. In `Generate Switch`, click **Add Routing Rule** and fill in its one condition:
   - Value 1 (switch it to **Expression**):
     `{{ $('Webhook').item.json.body.action === 'generate_description_repeat_client' && $('Webhook').item.json.body.form_data.keep_positioning === 'no' }}`
   - Operator: **Boolean → is true**. There is no Value 2.

   (The same check as two conditions: click **Add condition** under the first one; an AND/OR switch only
   appears between conditions once there are two. Leave it on AND.)
2. Turn on "Rename Output" and call it `generate repeat description`.
3. Connect the new output to **both** nodes the `generate description` output goes to: `Check If Image` and
   `Set tracker values`.

I checked the 35 nodes after that output in the 11 Nov export: none checks the action name, so the agent, its
response and its storage behave as for `generate_description`.

With `keep_positioning: "yes"`, no rule matches and there is no fallback, so **no agent runs**. No Respond node
runs either, so n8n replies when the execution ends, as it does for `save_*` actions. The app waits for that
reply before sending the next call.

## C. `save_repeat_worlds`: the old worlds in the new session's Worlds column

1. Paste `save-repeat-worlds-node.json`. It holds one node, `Set Repeat Worlds`, a copy of `Set Worlds`:
   - `App Session ID` = `{{ $('Webhook').item.json.body.session_id }}`
   - `Worlds` = `{{ JSON.stringify($('Webhook').item.json.body.form_data.worlds) }}`
2. In `Switch` (the save router), add a rule: `{{ $('Webhook').item.json.body.action }}` **equals**
   `save_repeat_worlds`. Use the same left value as its other rules. Connect the new output to
   `Set Repeat Worlds`.
3. Connect `Set Repeat Worlds` → the existing `Output Data Switch4`. That writes the value session-wide through
   `Record <Category> Updates`, exactly like `Set Worlds` does after the World Agent.

The app sends `worlds` in the World Agent's own shape, `[{"id","label","snapshot"}]`, so the column looks the
same as for generated worlds. Custom worlds also carry `"is_custom": true`.

**When:** with **Save Rankings**, just before the existing `save_worlds` (World Preferences), and only while the
old worlds are still the ones on screen. Custom worlds added by then go in too. If the salesperson regenerates
worlds instead, `generate_worlds` writes the new ones and this call isn't sent. It isn't sent straight after the
description because, for a changed brand, n8n replies before it writes the session's row (see D), so a
session-wide save sent right away could create a stray row.

## D. What changed: three new columns on the repeat campaign's row

The repeat campaign's description call (`generate_description_repeat_client`, kept or changed) also sends,
inside `form_data`:

| Key | Column | Values |
|---|---|---|
| `positioning_change` | **Positioning Change** | `Same`, or what was ticked: `Target audience`, `Promise of the brand`, `Others` (comma separated). Others lists the questions ticked "Changed": `Others (2.2, 4.1)` |
| `objectives_changed` | **Objectives Changed** | `Yes` or `No` |
| `previous_session_id` | **Previous Session ID** | App Session ID of the campaign it started from |

The call is sent only once both questions are answered, so all three are known. While the flow runs, the form's
own Generate button is hidden; the flow's button under the form ends each step. Regenerating from the review
view sends none of them.

These go on the row as it is created, not through a separate save call: for a changed brand the workflow
replies before `Record <Category> Inputs` writes the row (executionOrder v1, `Agent Setup` sits above it), so a
save sent straight after the reply could arrive before the row exists and create a stray row.

1. **First**, in all five bases (FMCG, Industrial, Lifestyle, Organised Retail, Healthcare), add three
   **Single line text** columns: `Positioning Change`, `Objectives Changed`, `Previous Session ID`. Spelling
   and capitals must match exactly. Do this before step 2: if n8n writes a column Airtable doesn't have, the
   row write fails, for the existing app too.
2. In each of the five `Set <Category> Values` nodes, click **Add Field** three times:

   | Name | Type | Value (Expression) |
   |---|---|---|
   | `Positioning Change` | String | `{{ $('Webhook').item.json.body.form_data.positioning_change \|\| '' }}` |
   | `Objectives Changed` | String | `{{ $('Webhook').item.json.body.form_data.objectives_changed \|\| '' }}` |
   | `Previous Session ID` | String | `{{ $('Webhook').item.json.body.form_data.previous_session_id \|\| '' }}` |

   The existing app never sends these keys, so its rows get the three columns blank. Nothing else changes.
3. Save and **Publish**.

## Test checklist

Lists:
- [ ] New client → Load Past Responses → Find Responses lists new entries only, no repeat campaigns, no filter
      buttons. The search box narrows the results.
- [ ] Existing client → category + salesperson → Find Responses: All / Repeat / New counts add up; repeat
      campaigns carry the "Repeat campaign" tag.

Salesperson account (world access):
- [ ] The list opens on All. The "Not sure what to do?" card is folded; clicking it opens the five situations.
- [ ] Open a New row → **Brand remains the same** → Continue → No → **Go to Worlds Stage**. The old description
      shows, then the old worlds. In Airtable the new session has a row with Action
      `generate_description_repeat_client`, the old description in Updated Positioning, and Positioning Change
      `Same` / Objectives Changed `No` / Previous Session ID = the old session. No positioning agent ran (check
      the n8n execution). No pack images box showed.
- [ ] Rank a world, write something in Optional Remarks → Save Rankings. The new session's rows get the old
      worlds in Worlds, then World Preferences and World Remarks.
- [ ] Open another, tick a change → Continue → edit in the form → Continue to ad objectives → Yes, edit 6.3 (or
      7.3) → add a pack image → **Generate Description**. The positioning agent runs; the new description shows
      with **Go to Worlds Stage** under it, which opens the old worlds. The row has the edited ad objectives and
      e.g. `Target audience` / `Yes` / the old session.
- [ ] A Repeat row shows two buttons. "Open this campaign" shows the review view (same App Session ID);
      "Start a new campaign from it" starts a 3rd campaign from it under another new session.
- [ ] Older campaigns' rows are unchanged: same App Session ID, same Worlds and Positioning as before.

Script accounts (pillar or story access):
- [ ] Existing client opens the list on Repeat. No Start/Continue buttons.
- [ ] A Repeat row → "Open this client" continues that session (same App Session ID): the review view shows,
      and pillars and stories land on it.
- [ ] Regenerating the description there writes a row tagged `generate_description_repeat_client`, not
      `generate_description`, with the three change columns blank.
- [ ] A New row (switch the filter to New) → "Open this client" starts a repeat campaign under a new session.
