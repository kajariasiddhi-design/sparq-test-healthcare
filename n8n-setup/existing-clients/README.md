# Existing clients (repeat campaigns): n8n setup

Written 2 Dec 2026, updated 4 Dec (one repeat tag; the picker also lists repeat campaigns). Built from the
**11 Nov workflow export** (`Sparq-test_healthcare (1).json`). Check node names and base/table IDs against the
workflow you're editing before pasting.

Everything here is **additive**. The existing app never sends these actions or keys, so nothing it sends or
receives changes. The only edits to existing nodes are one new rule each on `Switch2`, `Switch` and
`Generate Switch`. Each matches only a new action name.

## How it works

- Every repeat campaign (2nd, 3rd, 10th…) runs under a **new App Session ID**. Older campaigns' rows are never
  written to.
- Its brand positioning row is tagged **Action = `generate_description_repeat_client`**, whether the positioning
  was kept or generated again. Today's `Filter for Positionings` only lets `generate_description` and blank
  through, so repeat campaigns never show in today's Load Past Responses.
- **Salespeople**, Existing client: the picker lists the same rows as Load Past Responses **plus** every repeat
  campaign (tagged "Repeat campaign" in the app). For a 3rd campaign, they open the 2nd one, so it starts from
  the 2nd campaign's positioning, answers and worlds.
- **Accounts that pick it up after the salesperson** (pillar or story access: Krithika Narayanan, and since 4 Dec
  the pillar-only accounts such as Yogesh Kapil), Existing client: two choices. **Start a repeat campaign** works exactly like the salesperson picker. **Continue a repeat campaign**
  lists repeat campaigns only; opening one continues that campaign's session, like Load Past Responses.

## What the app sends

| Action | When | n8n change |
|---|---|---|
| `search_clients` | "Find responses" in both Load Past Responses and the Existing client picker (from 7 Dec; Load Past Responses used `search_discussions` before). The All / Repeat / New filter and the search box work on its results in the app. `repeat_only` is no longer sent | **New route** (A) |
| `generate_description_repeat_client` + `keep_positioning: "no"` | After both questions, positioning **changed** (and any regenerate in a repeat campaign) | **New Generate Switch rule** (B) |
| `generate_description_repeat_client` + `keep_positioning: "yes"` | After both questions, positioning **remains the same** | None: no rule matches, no agent runs (B) |
| `save_edits_positioning` | Straight after "remains the same", with the old positioning as `edited` | None, existing route |
| `save_repeat_worlds` | With **Save Rankings**, before `save_worlds`, when the old worlds are still the ones on screen | **New rule + one Set node** (C) |

The salesperson's flow (changed 4 Dec). **Nothing is sent until both questions are answered**, so the one
positioning row already holds the final form, the final ad objectives and what changed:
1. **Brand positioning changed?** "Remains the same", or the changes ticked (Others: a "Changed" tick next to
   each form question). With a change, the full form opens; "Continue to ad objectives" at its end.
2. **Ad objectives changed?** The form's objective questions show, locked unless "Yes".
3. **Then** "Continue with the same brand positioning" or "Generate new brand positioning" sends the
   positioning call. The brand positioning (old or new) shows, then the old worlds (kept or changed
   positioning), unranked, with the recommendation. The salesperson ranks them and presses Save Rankings. Pillar
   and story accounts pick it up with "Continue a repeat campaign".

`keep_positioning` is only read by the Generate Switch rule. It is not a column and is not written to Airtable.

## A. `search_clients`: the Existing client search

A copy of the Load Past Responses search with a different filter. The original `Filter for Positionings` is
**not touched**.

1. Paste `search-clients-nodes.json` onto the canvas. It holds 12 nodes: `Clients Category Switch` → five
   `Search <Category> clients` → `If Client Date Exists` → `Filter Clients by Date` →
   `Filter for Client Positionings` → `Sort Clients` → `Shape Client Results` → `Respond Clients`.
2. In `Switch2`, add a rule: `{{ $json.body.action }}` **equals** `search_clients`. Connect its new output to
   `Clients Category Switch`.
3. On the five `Search <Category> clients` nodes, re-select the Airtable credential. The base and table are
   copied from the 11 Nov export:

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
   is true (the rows today's search shows). The app stopped sending `repeat_only` on 7 Dec, so this is always
   on; the check can stay as it is. "Blank"
   here also covers a row where Airtable leaves the Action field out.

Two things differ from Code4 in `Shape Client Results`:
- It also returns `action`, so the app can tag repeat campaigns.
- It falls back to `Updated Positioning` when `Positioning` is empty, which is the case when the positioning was
  kept.

## B. `generate_description_repeat_client`: one new Generate Switch rule

The action contains "generate", so it takes the path every `generate_*` action already takes: `Switch2`
("contains generate") → `Input Data Switch` → `Set <Category> Values` → `Record <Category> Inputs`. That writes a
full row with **Action = `generate_description_repeat_client`**. The Record nodes have **typecast** on, so
Airtable adds the new value to the Action single-select by itself.

The same item reaches `<Category> Agent Setup` → `Generate Switch`. Today's rules use **equals**, so none
matches the new action. Add one rule so a changed positioning runs the positioning agent:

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
positioning because, for a changed positioning, n8n replies before it writes the session's row (see D), so a
session-wide save sent right away could create a stray row.

## D. What changed: three new columns on the repeat campaign's row

Added 4 Dec. The repeat campaign's positioning call (`generate_description_repeat_client`, kept or changed)
now also sends, inside `form_data`:

| Key | Column | Values |
|---|---|---|
| `positioning_change` | **Positioning Change** | `Same`, or what was ticked: `Target audience`, `Promise of the brand`, `Others` (comma separated). Others lists the questions ticked "Changed": `Others (2.2, 4.1)` |
| `objectives_changed` | **Objectives Changed** | `Yes` or `No` |
| `previous_session_id` | **Previous Session ID** | App Session ID of the campaign it started from |

The positioning call is sent only once both questions are answered, so all three are known. While the flow
runs, the form's own Generate button is hidden; the flow's button under the form ends each step.
A script account that continues a repeat campaign and regenerates its positioning sends none of them.

These go on the row as it is created, not through a separate save call: for a changed positioning the
workflow replies before `Record <Category> Inputs` writes the row (executionOrder v1, `Agent Setup` sits above
it), so a save sent straight after the reply could arrive before the row exists and create a stray row.

1. **First**, in all five test bases (FMCG, Industrial, Lifestyle, Organised Retail, Healthcare), add three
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

Salesperson account (not full access):
- [ ] Existing client → category + salesperson → Find responses lists the same rows as Load Past Responses.
- [ ] Open one, choose **Brand positioning remains the same** → Continue → No → Continue with the same brand
      positioning. The old positioning shows, then the old worlds. In Airtable the new session has a row with
      Action `generate_description_repeat_client` and the old positioning in Updated Positioning. No
      positioning agent ran (check the n8n execution).
- [ ] Rank a world → Save Rankings. The new session's rows get the old worlds in Worlds, then World Preferences.
- [ ] Open another, tick a change → Continue → edit in the form → Continue to ad objectives → Yes, edit 6.3 (or
      7.3) → Generate new brand positioning. The positioning agent runs; the new session's row has Action
      `generate_description_repeat_client` and the edited ad objectives.
- [ ] Load Past Responses: neither repeat campaign shows.
- [ ] Existing client → Find responses: both repeat campaigns show with a "Repeat campaign" tag.
- [ ] **Third campaign:** open one of those repeat campaigns from Existing client. Its positioning, answers and
      worlds come back, under another new session. Finish it; it shows in the picker too.
- [ ] Older campaigns' rows are unchanged: same App Session ID, same Worlds and Positioning as before.

- [ ] The repeat rows have Positioning Change, Objectives Changed and Previous Session ID filled in (e.g.
      `Same` / `No` / the old session; `Target audience, Others (2.2)` / `Yes` / the old session). New-client
      rows leave them blank.
- [ ] Positioning changed: the new positioning shows, then the **old** worlds, with rank controls and the
      recommendation.

Pillar and story accounts (pillar or full access):
- [ ] Existing client shows two choices: Start a repeat campaign and Continue a repeat campaign.
- [ ] Start a repeat campaign → Find responses lists the same rows as the salesperson picker, and opening one
      starts a new repeat campaign under a new session.
- [ ] Continue a repeat campaign → Find responses lists **only** repeat campaigns.
- [ ] Opening one continues that session (same App Session ID): pillars and stories land on it.
- [ ] Regenerating the positioning there writes a row tagged `generate_description_repeat_client`, not
      `generate_description`.
