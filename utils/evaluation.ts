/**
 * STORY EVALUATIONS
 *
 * WHAT THIS FILE DOES:
 * - Grades a pillar's stories with the two evaluation agents (hygiene + qualitative),
 *   calling OpenRouter straight from the browser. This replaces the n8n
 *   "SparQ story evals test" workflow: same model, same prompts, same output shape.
 * - Works out the prompt inputs (positioning, main message, language, product, category)
 *   from the same webhook context the rest of the app sends.
 * - Joins the two agents' answers per story, like the workflow's "Combine Evaluations" node.
 * - Small display helpers shared with StoryEvaluations.tsx (colours, the average score).
 */

import { Story, StoryEvaluation, HygieneEvaluation, PositioningEvaluation, CreativeEvaluation } from '../types';
import { callOpenRouterText } from './api';
import { QUALITATIVE_PROMPT, HYGIENE_PROMPT, QUALITATIVE_SCHEMA, HYGIENE_SCHEMA, fillPrompt } from './evaluationPrompts';

export const EVALUATION_MODEL = 'anthropic/claude-sonnet-4.6';

/** The prompts are written for three scripts at a time, so larger pillars are graded in groups of three. */
const SCRIPTS_PER_CALL = 3;

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export interface EvaluationInputs {
    brandName: string;
    positioning: string;
    message: string;
    language: string;
    product: string;
    category: string;
}

const text = (v: unknown): string => {
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(text).filter(Boolean).join(', ');
    return String(v).trim();
};

/** "Option: detail" lines, dropping the dangling ": " the transforms leave when no detail was typed. */
const optionLines = (v: unknown): string[] => {
    const list = Array.isArray(v) ? v : (typeof v === 'string' && v.trim() ? [v] : []);
    return list.map(item => String(item).trim().replace(/:\s*$/, '')).filter(Boolean);
};

/**
 * Builds the prompt inputs from the webhook context (getFullContext) and the brand description.
 * - Main message: "what the ad should communicate". Important Messages where the form has it,
 *   Ad Focus in FMCG and Industrial (the same question under another name). Never Ad Objectives.
 * - Product: what the brand sells. Healthcare gets everything the hospital offers, because an
 *   ad may feature equipment, doctors or a service rather than a department.
 */
export const buildEvaluationInputs = (context: any, positioning: string): EvaluationInputs => {
    const c = context || {};
    const category = text(c.category);
    const brandName = text(c['Ad Brand']) || text(c.adBrand) || text(c['Brand Name']) || text(c['Store Name']) || text(c['Hospital Name']);

    const messageLines = (category === 'fmcg' || category === 'industrial')
        ? optionLines(c['Ad Focus (in order of priority)'])
        : optionLines(c['Important Messages']);

    let product = '';
    if (category === 'retail') {
        product = text(c['Primary Categories']);
    } else if (category === 'healthcare') {
        const lines: [string, unknown][] = [
            ['Hospital', c['Hospital Name']],
            ['What makes it special', c["Hospital's Special Qualities"]],
            ['Specialties / medical services', c['Primary Specialties / Medical Services']],
            ['Main treatments', c['Main Treatments']],
            ['Ailments / specialties treated', c['Ailments / Specialties Offered']],
            ['Doctors', c['Popular Doctors']],
            ['Technology / equipment', c['Technology Used']],
            ['Service / trust', c['Service / Trust']],
            ['Time taken in diagnosis', c['Time Taken in Diagnosis']],
            ['Value / pricing', c['Value / Pricing']],
            ['Others', c['Others']],
        ];
        product = lines.map(([label, v]) => [label, text(v)] as const).filter(([, v]) => v).map(([label, v]) => `${label}: ${v}`).join('\n');
    } else {
        product = text(c['Product to Showcase']) || text(c['Products/Brands Offered']);
    }

    return {
        brandName,
        positioning: positioning.trim(),
        // A JSON list of lines, the same form the n8n test runs received
        message: messageLines.length ? JSON.stringify(messageLines) : '',
        language: text(c['Dialogue Language']),
        product: product || brandName,
        category,
    };
};

/** English positioning text from the brand description response (edits are saved into it). */
export const positioningText = (positioning: unknown): string => {
    if (!positioning) return '';
    if (typeof positioning === 'string') return positioning;
    if (typeof positioning === 'object') {
        const p = positioning as Record<string, string>;
        return p.english_positioning || p.en_positioning || Object.values(p).find(v => typeof v === 'string') || '';
    }
    return '';
};

// ---------------------------------------------------------------------------
// The script sent for grading
// ---------------------------------------------------------------------------

/** The version of a story on screen: the original, an older version being viewed, or the latest (with edits). */
export const getDisplayedStory = (story: Story): Story => {
    if (story.isViewingOriginal && story.originalStory) return story.originalStory;
    if (story.currentVersionIndex !== undefined && story.currentVersionIndex !== -1 && story.versions?.[story.currentVersionIndex]) {
        return story.versions[story.currentVersionIndex];
    }
    return story;
};

/**
 * Only the story's own content goes to the agents. A whitelist, so UI fields (old grades,
 * versions, flags) can never leak into the script being graded.
 */
const NARRATIVE_FIELDS: (keyof Story)[] = [
    'genre', 'title', 'logline', 'overview', 'setting', 'storyline', 'story', 'frames', 'signature_device', 'ending_moment', 'tagline',
];

export const narrativeOf = (story: Story): Partial<Story> => {
    const out: Record<string, unknown> = {};
    for (const key of NARRATIVE_FIELDS) {
        const v = story[key];
        if (v !== undefined && v !== null && v !== '') out[key] = v;
    }
    return out as Partial<Story>;
};

/** Fingerprint of a story's content, compared later to spot edits made after grading. */
export const scriptFingerprint = (story: Story): string => JSON.stringify(narrativeOf(story));

const scriptMessage = (brandName: string, stories: Story[]): string =>
    JSON.stringify({ brand_name: brandName, stories: stories.map(narrativeOf) });

/** Same job as n8n's Structured Output Parser: tell the model the shape to answer in. */
const withFormat = (message: string, schema: string): string =>
    `${message}\n\nReturn your answer as JSON only, in exactly this shape (the values here are placeholders; replace them with your own):\n${schema}`;

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/** Pulls the evaluations array out of a reply, tolerating code fences and a wrapping "output". */
export const parseEvaluations = (reply: string): any[] => {
    let s = reply.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('The reply had no JSON in it');
    s = s.slice(start, end + 1);
    let parsed: any;
    try {
        parsed = JSON.parse(s);
    } catch {
        throw new Error('The reply was not valid JSON');
    }
    const root = parsed?.output ?? parsed;
    const list = Array.isArray(root) ? root : root?.evaluations;
    if (!Array.isArray(list) || list.length === 0) throw new Error('The reply had no evaluations in it');
    return list;
};

/** Finds the entry for the story at position i, by story_number first (1-based), then by order. */
const entryFor = (list: any[], i: number): any =>
    list.find(e => Number(e?.story_number) === i + 1) ?? list[i];

const errorText = (reason: unknown): string =>
    reason instanceof Error ? reason.message : String(reason || 'Unknown error');

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

/**
 * Grades the given stories (the versions on screen, edits included) and returns one
 * StoryEvaluation per story, in the same order. The two agents run at the same time and
 * may fail separately: a story then carries whichever half came back, plus the error.
 * Throws only when neither agent returned anything usable.
 */
export const runStoryEvaluation = async (
    stories: Story[],
    inputs: EvaluationInputs,
    apiKey: string,
): Promise<StoryEvaluation[]> => {
    if (!apiKey) throw new Error('OpenRouter API key is missing. Please check your .env.local file.');
    if (!stories.length) throw new Error('There are no stories to evaluate.');

    const qualitativeSystem = fillPrompt(QUALITATIVE_PROMPT, inputs as unknown as Record<string, string>);
    const hygieneSystem = fillPrompt(HYGIENE_PROMPT, inputs as unknown as Record<string, string>);

    const groups: Story[][] = [];
    for (let i = 0; i < stories.length; i += SCRIPTS_PER_CALL) groups.push(stories.slice(i, i + SCRIPTS_PER_CALL));

    const graded = await Promise.all(groups.map(async group => {
        const message = scriptMessage(inputs.brandName, group);
        const [qualitative, hygiene] = await Promise.allSettled([
            callOpenRouterText(qualitativeSystem, withFormat(message, QUALITATIVE_SCHEMA), apiKey, { model: EVALUATION_MODEL }).then(parseEvaluations),
            callOpenRouterText(hygieneSystem, withFormat(message, HYGIENE_SCHEMA), apiKey, { model: EVALUATION_MODEL }).then(parseEvaluations),
        ]);
        if (qualitative.status === 'rejected') console.error('Qualitative evaluation failed', qualitative.reason);
        if (hygiene.status === 'rejected') console.error('Hygiene evaluation failed', hygiene.reason);
        return { group, qualitative, hygiene };
    }));

    if (graded.every(g => g.qualitative.status === 'rejected' && g.hygiene.status === 'rejected')) {
        const first = graded[0];
        const reason = first.qualitative.status === 'rejected' ? first.qualitative.reason : '';
        throw new Error(`The evaluation did not come back: ${errorText(reason)}`);
    }

    const evaluatedAt = new Date().toISOString();
    return graded.flatMap(({ group, qualitative, hygiene }) => group.map((story, i): StoryEvaluation => {
        const q = qualitative.status === 'fulfilled' ? entryFor(qualitative.value, i) : undefined;
        const h = hygiene.status === 'fulfilled' ? entryFor(hygiene.value, i) : undefined;
        const hygieneHalf: HygieneEvaluation | undefined = h ? {
            regulation: h.regulation,
            denigration: h.denigration,
            disclaimers_and_substantiation: h.disclaimers_and_substantiation,
            hygiene_overall: h.hygiene_overall,
        } : undefined;
        return {
            story_number: i + 1,
            story_title: (q?.story_title || h?.story_title || story.title || story.genre || '').toString(),
            hygiene: hygieneHalf,
            positioning: q?.positioning as PositioningEvaluation | undefined,
            creative: q?.creative as CreativeEvaluation | undefined,
            hygieneError: hygiene.status === 'rejected' ? errorText(hygiene.reason) : (h ? undefined : 'No hygiene result for this story'),
            qualitativeError: qualitative.status === 'rejected' ? errorText(qualitative.reason) : (q ? undefined : 'No positioning or creative result for this story'),
            evaluatedAt,
            model: EVALUATION_MODEL,
            gradedScript: scriptFingerprint(story),
        };
    }));
};

// ---------------------------------------------------------------------------
// Saving to Airtable (through n8n, action "save_evaluation")
// ---------------------------------------------------------------------------

/**
 * The two text columns written for one evaluation run:
 * - Story: the stories exactly as graded (edits included), in the same {output: {brand_name, stories}}
 *   shape the Story column already holds for generated stories.
 * - Evaluations: the grades, one entry per story, in the same order.
 */
export const buildEvaluationRecord = (
    gradedStories: Story[],
    results: StoryEvaluation[],
    inputs: EvaluationInputs,
    pillarName: string,
): { story: string; evaluations: string } => {
    const story = JSON.stringify({
        output: {
            brand_name: inputs.brandName,
            stories: gradedStories.map(s => ({ pillar_id: s.pillar_id || pillarName, ...narrativeOf(s) })),
        },
    });
    const evaluations = JSON.stringify(results.map(r => ({
        story_number: r.story_number,
        story_title: r.story_title,
        pillar: pillarName,
        ...(r.hygiene ? r.hygiene : {}),
        ...(r.positioning ? { positioning: r.positioning } : {}),
        ...(r.creative ? { creative: r.creative } : {}),
        ...(r.hygieneError ? { hygiene_error: r.hygieneError } : {}),
        ...(r.qualitativeError ? { qualitative_error: r.qualitativeError } : {}),
        evaluated_at: r.evaluatedAt,
        model: r.model,
    })));
    return { story, evaluations };
};

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

export const TONE = {
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    grey: 'bg-slate-100 text-slate-600 border-slate-200',
};

/** 4 and up green, 3–3.5 amber, 2.5 and below red. A half takes the colour of the lower whole number. */
export const scoreTone = (score: number | undefined): string => {
    if (typeof score !== 'number' || isNaN(score)) return TONE.grey;
    if (score >= 4) return TONE.green;
    if (score >= 3) return TONE.amber;
    return TONE.red;
};

export const statusTone = (status: string | undefined): string => {
    if (status === 'PASS') return TONE.green;
    if (status === 'NEEDS DISCLAIMER') return TONE.amber;
    if (status === 'FAIL') return TONE.red;
    return TONE.grey;
};

/** Low is green, Medium amber, High red. Used for Production Load complexity. */
export const loadTone = (level: string | undefined): string =>
    level === 'Low' ? TONE.green : level === 'Medium' ? TONE.amber : level === 'High' ? TONE.red : TONE.grey;

/** High is green, Medium amber, Low red. Used for Visual clarity. */
export const clarityTone = (level: string | undefined): string =>
    level === 'High' ? TONE.green : level === 'Medium' ? TONE.amber : level === 'Low' ? TONE.red : TONE.grey;

/** Creative Quality overall: the average of the two sub-scores, to the nearest half. Worked out here, not taken from the agent. */
export const creativeOverall = (a?: number, b?: number): number | undefined => {
    const scores = [a, b].filter((n): n is number => typeof n === 'number' && !isNaN(n));
    if (!scores.length) return undefined;
    return Math.round((scores.reduce((x, y) => x + y, 0) / scores.length) * 2) / 2;
};

/** 3.5 stays "3.5", 4 shows as "4". */
export const formatScore = (n: number | undefined): string =>
    typeof n === 'number' && !isNaN(n) ? (Number.isInteger(n) ? String(n) : n.toFixed(1)) : '–';

/** "10 Sep 2026, 1:32 pm" */
export const formatGradedAt = (iso: string | undefined): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
    return `${date}, ${time}`;
};
