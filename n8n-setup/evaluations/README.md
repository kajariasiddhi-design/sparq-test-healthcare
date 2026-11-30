# Saving story evaluations to Airtable

The app grades stories itself (no n8n). After each pillar is graded it sends **one** webhook
call, action `save_evaluation`, and n8n adds **one new row** to that category's base.

| Column | What goes in it |
|---|---|
| Action | `save_evaluation` |
| Datetime | when it was saved |
| Execution ID | this n8n run |
| App Session ID | links the row to the rest of that session's rows |
| Brand Name | the brand |
| Story | the pillar's stories **exactly as graded, edits included**, in the same `{"output": {"brand_name", "stories": [...]}}` shape as generated stories |
| Evaluations | **new column**: the grades for those stories, one entry per story, same order |

There's no Salesperson on these rows on purpose. "Load responses" lists every row that has a
salesperson, and evaluation rows would show up there as near-empty entries.

## Setup (do the steps in this order)

### 1. Airtable: add the column in all five bases

In **FMCG-DB.csv, Industrial-DB.csv, Lifestyle-DB.csv, Organised Retail-DB.csv and Healthcare-DB.csv**,
add a field named exactly **`Evaluations`**, type **Long text**.

Do this first. Airtable rejects a write that names a column it doesn't have, and that failed
write ends the save.

### 2. n8n: add the route

1. Open the **Switch** node. It's the one routing `save_pillars`, `save_worlds` and the other saves.
   Add a routing rule:
   - Value 1: `{{ $('Webhook').item.json.body.action }}`
   - Operation: **is equal to**
   - Value 2: `save_evaluation`

   This creates a new output (output 5, the sixth one).
2. Paste the node from `set-saved-evaluation-node.json` onto the canvas: copy the whole file,
   then press Ctrl+V in n8n. It adds **Set Saved Evaluation**.
3. Connect the Switch's new output to **Set Saved Evaluation**.
4. Connect **Set Saved Evaluation** to **Output Data Switch**. That's the same node that
   **Set Saved Pillars** and **Set Story** feed into, and it sends the row to the right base's
   **Record <Category> Inputs** node.
5. In each of the five **Record <Category> Inputs** nodes, refresh the column list, so n8n
   knows about the new Evaluations field.
6. Save the workflow.

No other nodes change. **Switch2** already sends any action containing "save" to **Switch**.

### 3. Check

- Evaluate one pillar in the app.
- Under the Evaluations heading you should see **"Saved to records."**
- If it says **"Couldn't save to records."**, open n8n → Executions and look for the failed run.
  The usual cause is a base missing the Evaluations column. Fix it, then click **Try again** in
  the app. That resends the same grades and doesn't grade the stories again.
