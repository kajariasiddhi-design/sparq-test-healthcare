# Story Evaluations — build sketch (no n8n)

**Status:** built 25 Nov 2026 (not committed). One real run on the Moo Milk stories: both agents answered for all three stories in 44 s.

**Build decisions on the flow (25 Nov):**
- Evaluate comes before the storyboard. A user grades a pillar's stories, then picks stories for the storyboard.
- The button grades **all the stories in the open pillar tab**, not only the storyboard picks. The prompts are written for three scripts per call, and picks are made after grading. Pillars with more than three stories (e.g. a custom story added) are graded in groups of three.
- Evaluations sit under the pillar's story cards. The storyboard stays where it was.
- The version on screen is what gets graded, edits included. If a story is edited after grading, its tab shows "Edited" and its panel shows a note asking for a re-evaluation. The storyboard already uses the on-screen version.

**Sources of truth**
- **What gets built:** the workflow export `SparQ story evals test (5).json`. Its two prompts, two schemas and the Combine step are final.
- **How it looks:** the "SparQ Evaluation Screens" mock (https://claude.ai/artifact/1KUXrRpBtWf2u4gEWFvcGX). Where the mock and the workflow disagree, the workflow wins, and the gaps are listed in §6.
- **Names:** keys, check numbers and group headers exactly as they appear in the workflow and the mock.

---

## 1. What changes from n8n

| n8n node | In the app |
|---|---|
| On form submission + Edit Fields | Not needed. The app already holds every input (see §3). |
| Qualitative check + model + parser | One OpenRouter call from the browser, `anthropic/claude-sonnet-4.6` |
| Hygiene check + model + parser | A second OpenRouter call, at the same time as the first |
| Merge + Combine Evaluations | A short function in `utils/evaluation.ts` that does the same join by `story_number` |
| Append row in sheet | Dropped for now. Results are saved on the story in the browser (see §7) |

Same model, same prompts and same output shape, so the grades should match a run through the n8n rig.

This follows the pattern mood boards already use: `callOpenRouterImage` in `utils/api.ts`, with the same `VITE_OPENROUTER_API_KEY`.

---

## 2. Files

| File | New / changed | What goes in it |
|---|---|---|
| `utils/evaluationPrompts.ts` | new | The two prompts copied word for word from the workflow, plus both schemas. The only edits are the fill-ins: `{{ $json.positioning }}` becomes `${positioning}`, and so on. |
| `utils/api.ts` | changed | `callOpenRouterText(systemPrompt, userMessage, apiKey, options)`, the text sibling of `callOpenRouterImage`. Returns the reply text. |
| `utils/evaluation.ts` | new | `runStoryEvaluation(stories, inputs)`: builds the script, runs both calls, parses and joins them. Also the parsers, the score-colour helper and the `CQ` label table. |
| `types.ts` | changed | `StoryEvaluation` types (§4); `evaluation?` on `Story`; `isEvaluating?` and `evaluationError?` on `AdPillar`. |
| `hooks/usePillarOperations.ts` | changed | `handleEvaluateStories(pillarIndex)` and the session gate (§5). |
| `components/StoryEvaluations.tsx` | new | The Evaluations section: story tabs and the three check groups. |
| `components/AdCreative.tsx` | changed | The "Evaluate all stories" button and the `<StoryEvaluations>` section inside each pillar's tab panel, under its story cards. |
| `App.tsx` | changed | Passes the inputs through. Clears `isEvaluating` on stories restored from `sparq_adPillars`, so a reload never shows a spinner that never ends. |

---

## 3. Inputs (what fills the prompts)

| Prompt fill-in | Comes from |
|---|---|
| `positioning` | The brand description on screen: `brandDescriptionResponse.positioning`, English text, with any edits |
| `message` | The answer to "what the ad should communicate", as `option: detail` lines. **Lifestyle, Retail, Healthcare:** "Important Messages" (`adImportantMessages` + `adMessageDetails`). **FMCG, Industrial:** these forms have no Important Messages field. The same question is Ad Focus (`adFocus` + `adFocusDetails`): "Is there 1 or 2 main things you'd like to focus on in the ad?" in FMCG, and "What is the most important thing the ad should communicate?" in Industrial. It's sent as "Ad Focus (in order of priority)". The n8n test rows used this too, e.g. "Name/shape/logo/tagline: highlight logo". Ad Objectives is never used. |
| `language` | `dialogueLanguage`. A blank value is fine, because the prompt handles it |
| `product` | What the brand sells. **FMCG, Industrial, Lifestyle:** `productName`. **Retail:** `primaryCategories`, with the Others text. **Healthcare:** not one field. A hospital ad may be about a department, a piece of equipment, the doctors or the service, so `product` becomes a short labelled list of everything the form says the hospital offers, with empty lines skipped:<br>• Hospital: `hospitalName`<br>• What makes it special: `brandSpecial`<br>• Specialties / services: `primarySpecialties` (+ `specialtyScope`)<br>• Treatments: `treatments` + `treatmentsOther`<br>• Ailments treated: `specialAilments`<br>• Doctors: `specialDoctors`<br>• Technology / equipment: `specialTechnology`<br>• Service: `specialService`, `specialDiagnosisTime`, `specialValue`, `specialOthers`<br>The hygiene agent then judges against whichever of these the script is actually about. That matters, because medical-claim rules depend on what's being advertised. If every line is empty, fall back to the brand / store / hospital name. |
| `category` | Current category (`fmcg`, `industrial`, `lifestyle`, `retail`, `healthcare`) |
| `script` (the message itself) | The pillar's three stories as JSON, in order |

**Script hygiene.** Send only the narrative fields: `genre`, `overview`, `logline`, `story`, `frames`, `ending_moment`, `tagline`. The list is a whitelist, so new fields can't slip in.

The other repo learned this the hard way. It sent the whole story object, and the agents ended up reading their own previous grades and old versions inside the script they were grading.

When a story has versions, send the version on screen.

`story_title` comes back from the agent. On the tabs, show the pillar plus the genre ("P1 - Physiological · Emotional"), as the mock does.

---

## 4. Data shape (keys exactly as the workflow schemas)

```ts
interface StoryEvaluation {
  story_number: number;
  story_title: string;
  // Hygiene agent
  regulation?: { status: 'PASS' | 'NEEDS DISCLAIMER' | 'FAIL'; reason: string; regulation_cited: string; disclaimer_wording: string };
  denigration?: { status: 'PASS' | 'FAIL'; reason: string; suggested_fix: string };
  disclaimers_and_substantiation?: { status: 'PASS' | 'NEEDS DISCLAIMER' | 'FAIL'; reason: string; disclaimer_wording: string };
  hygiene_overall?: 'PASS' | 'NEEDS DISCLAIMER' | 'FAIL';   // kept, not shown
  // Qualitative agent
  positioning?: {
    positioning_fit: { score: number; what_fits: string; what_pulls_against: string[] };
    priority_message: { score: number; what_lands: string; what_is_missing: string[]; coverage: 'full' | 'partial' | 'no' };
  };
  creative?: {
    creative_quality: { resonance_with_tg: { score: number; note: string }; brand_recall: { score: number; note: string }; overall: number };
    production_load: {
      characters: number; locations: number; scenes: number; shots: number; transitions: number;
      complexity: 'Low' | 'Medium' | 'High'; what_drives_the_count: string;
      visual_clarity: { rating: 'High' | 'Medium' | 'Low'; what_is_vague: string[] };
    };
    language_check: { has_errors: boolean; errors: { written: string; issue: string; correct: string }[] };
  };
  // Added by the app
  evaluatedAt: string;   // ISO time, drives the "Graded …" line
  model: string;
}
```

All three halves are optional. If one call fails, the other half still shows (§5).

---

## 5. Behaviour

**The flow**
1. **Trigger.** One "Evaluate all stories" button at the foot of each pillar's story grid. It grades that pillar's three stories in one go. There is no per-card button.
2. **Calls.** Both agents run at the same time and are allowed to fail separately: hygiene and qualitative are independent. Expect about a minute.
3. **While it runs.** Each story card shows "Evaluating…", then "Evaluated". Afterwards the button reads "Re-evaluate all stories".

**Parsing the reply**
- n8n's parser adds the schema to the prompt and checks the JSON that comes back. The app does the same: it appends the schema with a "return JSON only" line, then parses forgivingly (strips a ```json fence and finds the outer `{…}`).
- The prompts' own wording stays untouched.

**Joining the two halves**
- Results are matched to stories by `story_number`, falling back to position, which is the same rule the Combine node uses.
- They are saved on `story.evaluation`.

**When a call fails**
- If one half fails, the other half still shows, with a line saying which checks didn't come back and a Re-evaluate prompt.
- If both fail, an error appears on the pillar.

**Session gate.** The Evaluations section opens only after a press in this session. Stored grades stay hidden after a reload until someone presses Evaluate or "Show last evaluation". The sparq-current-version build added this rule after grades kept appearing on screen before anyone had asked for them.

**Access.** Only accounts that can reach the story-generation stage see Evaluations and the Storyboard.
- In the code today that's `ACCESS_LEVELS.FULL`. The "Generate Stories" button is already gated on it, and so is the Storyboard. `PILLAR_ONLY` accounts stop at pillars and `WORLD_ONLY` accounts stop at worlds, so the Storyboard already follows this rule.
- To keep them tied together, add one helper, `canAccessStoryStage(accessLevel)`. Generate Stories, Translate, Export Brief, Storyboard and Evaluations all use it, so if the story-stage rule ever changes, they all move together.

---

## 6. Screen (the mock, adjusted to the final workflow)

**Layout**
- The "Evaluations" heading and a subtitle with "Graded <date, time>".
- Story tabs: pillar eyebrow plus story title. No scores on the tabs, and one story's panel open at a time.
- Inside each panel, three groups. Each group header has an Expand/Collapse-all button. Cards start collapsed and show only the heading and badge.
- Colours: green for PASS or a score of 4 or more, amber for NEEDS DISCLAIMER or 3–3.5, red for FAIL or 2.5 and below.
  - Halves follow the lower whole number. 3.5 is a 3 and a 4 averaged, so one sub-score still needs work, and it stays amber. 2.5 is red. 4.5 is green.

**Hygiene checks** (3 across)
- **01 Regulation:** PASS / NEEDS DISCLAIMER / FAIL. When expanded, it shows the reason and `regulation_cited` (hidden when empty).
- **02 Respectful Portrayal:** PASS / FAIL. When expanded, it shows the reason and `suggested_fix`.
- **03 Disclaimers:** PASS / NEEDS DISCLAIMER / FAIL. When expanded, it shows the reason.
- For 01 and 03 on NEEDS DISCLAIMER: a "Disclaimer to add" box with Copy, in the normal body font.
- On PASS, the card shows the standard pass line from the mock, because the agent now leaves the reason empty on PASS.

**Brand positioning checks** (2 across)
- **05 Positioning match** (score out of 5). When expanded: "What fits:" and a "Not covered" bullet list (`what_pulls_against`).
- **06 Main message coverage** (score out of 5). When expanded: "What lands:" and a "Not covered" list (`what_is_missing`).
- **"Partially covered"** appears on the 06 card only when the score is 2 or lower. It's a red badge next to the score. At 3 and above it doesn't show at all.

**Creative checks** (Creative Quality tall on the right, two cards stacked on the left)
- **09 Creative Quality:** two always-visible rows, Resonance with TG and Brand recall, each with a score badge. Then **"Overall N/5 = average of the two"**, with halves shown (e.g. "3.5/5"). When expanded, it shows each sub-score's note.
  - The app works out the overall from the two scores, so it's always a true average to the nearest half. It doesn't trust the agent's own `overall` figure.
- **10 Production Load:**
  - The badge shows complexity (Low/Medium/High).
  - Visible while collapsed: the line "Characters · Locations · Scenes · Shots · Transitions" and a **Visual clarity** row with a High/Medium/Low badge.
  - When expanded: `what_drives_the_count`, plus a "Hard to picture" list (`what_is_vague`) when it isn't empty.
- **12 Language:** a "No errors" or "N errors" badge. When expanded, each error shows what's written, what's wrong, and a "Correct" box with Copy.

**Where this differs from the mock**

| What | Mock | Final workflow → build |
|---|---|---|
| Creative Quality overall | lowest of the two | **average of the two**, halves shown |
| 06 coverage badge | "partial coverage" | **"Partially covered"**, only at a score of 2 or lower |
| Sub-score keys | `involvement` / `brand_registers` | `resonance_with_tg` / `brand_recall` |
| Visual clarity | not in mock | new row on Production Load, as above |
| `hygiene_overall` | not shown | still returned, still not shown |
| PASS reasons | mock has a sentence | agent leaves them empty, so the app shows a fixed pass line |

**Left out on purpose**
- The mock's "Brand Brief and Positioning" panel: the app already shows this above.
- The world-mismatch warning.
- The guided-rewrite flow: it isn't in the final workflow.

---

## 7. Saving

- Grades are saved on each story inside `sparq_adPillars`, the localStorage key that already persists, so they survive a reload on the same machine.
- **Superseded 27 Nov: each run is now also saved to Airtable.**
  - After a pillar is graded, the app sends one `save_evaluation` webhook call, and n8n adds one row to that category's base.
  - The row has **Story** (the stories exactly as graded, edits included) and a new **Evaluations** column (the grades).
  - The status shows next to "Graded …": "Saved to records" or "Couldn't save to records · Try again". Try again resends the same grades without re-grading.
  - Setup steps and the n8n node are in `n8n-setup/evaluations/`.
  - The app still doesn't read grades back from Airtable.

---

## 8. Risks

- **The API key is visible in the browser.** That's already true for mood boards. **Decided 25 Nov: use the same `VITE_OPENROUTER_API_KEY`**, with no separate key.
- **Cost:** two Sonnet calls for each press.
- **Closing the tab mid-run** loses that run. The gate makes sure it doesn't leave a stuck spinner.
- **Changing a prompt now means editing `utils/evaluationPrompts.ts` and redeploying.** Prompts are plain text in git, so they never go through Word again.

---

## 9. Testing

- Run the Moo Milk and Unitaste stories from the Story Eval Paste-Board through the app.
- Compare with the same rows run through the n8n rig: same model and same prompts, so the scores should be close.
- Check each category once, and Healthcare first, since this is the live app.
- Check the browser network tab for exactly two calls per press.

---

## 10. Decisions (Siddhi, 25 Nov 2026)

1. **Priority message:** the "what the ad should communicate" answer. That's Important Messages where the form has it, and Ad Focus in FMCG and Industrial (§3).
2. **Product:** what the brand sells. Use the products or services field per category, falling back to the brand name. For Healthcare, use the full list of what the hospital offers (specialties, treatments, doctors, technology/equipment, services), not just primary specialties (§3).
3. **Saving:** browser only for now.
4. **API key:** same OpenRouter key.
5. **Average overall:** halves shown. Colours as in §6.
6. **Access:** only accounts that can reach story generation, for both Evaluations and the Storyboard (§5).
7. **06 badge:** "Partially covered" only at a score of 2 or lower.

No open questions left. Further changes from the sparq-current-version chats are still to come.
