/**
 * STORY EVALUATIONS (COMPONENT)
 *
 * WHAT THIS FILE DOES:
 * - Sits under a pillar's story cards: the "Evaluate all stories" button, then the
 *   Evaluations section with one tab per story.
 * - Each story's panel has the three check groups from the "SparQ Evaluation Screens" mock:
 *   Hygiene checks (01, 02, 03), Brand positioning checks (05, 06), Creative checks (09, 10, 12).
 * - The section opens only after a press in this session ("Evaluate" or "Show last evaluation"),
 *   so stored grades don't appear on screen before anyone asks for them.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Story, StoryEvaluation } from '../types';
import {
    clarityTone, creativeOverall, formatGradedAt, formatScore, getDisplayedStory, loadTone,
    scoreTone, scriptFingerprint, statusTone, TONE,
} from '../utils/evaluation';

export interface EvaluationStory extends Story {
    pIdx: number;
    sIdx: number;
    pillarName: string;
}

interface StoryEvaluationsProps {
    pIdx: number;
    stories: EvaluationStory[];
    isEvaluating: boolean;
    evaluationError?: string;
    isOpen: boolean;
    onOpen: () => void;
    onEvaluate: () => void;
    saveStatus?: 'saving' | 'saved' | 'failed';
    onRetrySave?: () => void;
}

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

const Chevron: React.FC<{ open: boolean; className?: string }> = ({ open, className = 'h-3.5 w-3.5' }) => (
    <svg className={`${className} flex-none text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
    </svg>
);

const Badge: React.FC<{ tone: string; children: React.ReactNode }> = ({ tone, children }) => (
    <span className={`flex-none px-2 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-wide tabular-nums ${tone}`}>{children}</span>
);

const CopyButton: React.FC<{ text: string; className: string }> = ({ text, className }) => {
    const [copied, setCopied] = useState(false);
    return (
        <button
            type="button"
            onClick={() => {
                navigator.clipboard?.writeText(text).catch(() => { /* ignore */ });
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
            }}
            className={`flex-none px-2.5 py-1 rounded-md border bg-white text-[11px] font-bold transition-colors ${className}`}
        >
            {copied ? 'Copied' : 'Copy'}
        </button>
    );
};

const Callout: React.FC<{ label: string; text: string; tone: 'amber' | 'green' }> = ({ label, text, tone }) => {
    const box = tone === 'amber' ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50';
    const head = tone === 'amber' ? 'text-amber-700' : 'text-emerald-700';
    const btn = tone === 'amber' ? 'border-amber-200 text-amber-700 hover:bg-amber-100' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-100';
    return (
        <div className={`flex justify-between items-start gap-2.5 rounded-lg border px-2.5 py-2 ${box}`}>
            <div>
                <span className={`block text-[10px] font-black uppercase tracking-wider mb-1 ${head}`}>{label}</span>
                <span className="text-[12.5px] leading-relaxed text-slate-800">{tone === 'amber' ? <>&ldquo;{text}&rdquo;</> : text}</span>
            </div>
            <CopyButton text={text} className={btn} />
        </div>
    );
};

const Bullets: React.FC<{ items?: string[] }> = ({ items }) => {
    const list = (items || []).filter(i => i && i.trim());
    if (!list.length) return null;
    return <ul className="list-disc pl-4 space-y-1">{list.map((t, i) => <li key={i}>{t}</li>)}</ul>;
};

const Lead: React.FC<{ label: string; text?: string }> = ({ label, text }) =>
    text ? <p><span className="font-semibold text-slate-700">{label}</span> {text}</p> : null;

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <div className="flex items-center justify-between gap-2.5">
        <span className="text-[12.5px] font-bold text-slate-800">{label}</span>
        {children}
    </div>
);

/** One check card: heading + badge always visible, an optional gist under it, details on click. */
const CheckCard: React.FC<{
    code: string;
    title: string;
    badges: React.ReactNode;
    gist?: React.ReactNode;
    open: boolean;
    onToggle: () => void;
    className?: string;
    children: React.ReactNode;
}> = ({ code, title, badges, gist, open, onToggle, className = '', children }) => (
    <div className={`flex flex-col rounded-lg border bg-slate-50 overflow-hidden transition-colors ${open ? 'border-slate-300' : 'border-slate-200 hover:border-slate-300'} ${className}`}>
        <button type="button" onClick={onToggle} aria-expanded={open} className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left">
            <span className="flex-none w-5 font-mono text-[11px] text-slate-400">{code}</span>
            <span className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
                <span className="text-[13px] font-bold text-slate-800">{title}</span>
                {badges}
            </span>
            <Chevron open={open} />
        </button>
        {gist}
        {open && (
            <div className="mx-3 pt-2.5 pb-3 pl-[30px] border-t border-dashed border-slate-200 text-[12.5px] leading-relaxed text-slate-600 space-y-2">
                {children}
            </div>
        )}
    </div>
);

const GroupHeader: React.FC<{ label: string; allOpen: boolean; onToggle: () => void }> = ({ label, allOpen, onToggle }) => (
    <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-1.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
        <button
            type="button"
            onClick={onToggle}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-bold uppercase tracking-wider transition-colors border-slate-300 text-slate-500 bg-white hover:text-slate-700 hover:border-slate-400"
        >
            <Chevron open={allOpen} className="h-3 w-3" />
            <span>{allOpen ? 'Collapse' : 'Expand'}</span>
        </button>
    </div>
);

const Missing: React.FC<{ what: string; error?: string }> = ({ what, error }) => (
    <div className="mx-4 mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] leading-relaxed text-amber-800">
        {what} didn&rsquo;t come back for this story{error ? ` (${error})` : ''}. Re-evaluate to try again.
    </div>
);

const titleCase = (s?: string) => (s || '').replace(/\b\w/g, c => c.toUpperCase());

const PASS_LINES = {
    regulation: 'No prohibited products, false claims, competitor identification, indecency or dangerous acts found.',
    denigration: 'No group is targeted, stereotyped or belittled.',
    disclaimers: 'No claim needs proof on file or an on-screen disclaimer.',
};

const HYGIENE_CODES = ['01', '02', '03'];
const POSITIONING_CODES = ['05', '06'];
const CREATIVE_CODES = ['09', '10', '12'];

// ---------------------------------------------------------------------------
// One story's panel
// ---------------------------------------------------------------------------

const EvaluationPanel: React.FC<{ evaluation: StoryEvaluation; isStale: boolean }> = ({ evaluation, isStale }) => {
    const [open, setOpen] = useState<Record<string, boolean>>({});
    const toggle = (code: string) => setOpen(o => ({ ...o, [code]: !o[code] }));
    const allOpen = (codes: string[]) => codes.every(c => open[c]);
    const toggleGroup = (codes: string[]) => {
        const next = !allOpen(codes);
        setOpen(o => ({ ...o, ...Object.fromEntries(codes.map(c => [c, next])) }));
    };

    const h = evaluation.hygiene;
    const pos = evaluation.positioning;
    const cr = evaluation.creative;

    const reg = h?.regulation;
    const den = h?.denigration;
    const dis = h?.disclaimers_and_substantiation;

    const fit = pos?.positioning_fit;
    const msg = pos?.priority_message;

    const cq = cr?.creative_quality;
    const resonance = cq?.resonance_with_tg?.score;
    const recall = cq?.brand_recall?.score;
    const overall = creativeOverall(resonance, recall);

    const load = cr?.production_load;
    const clarity = load?.visual_clarity;
    const langErrors = (cr?.language_check?.errors || []).filter(e => e && (e.written || e.issue || e.correct));
    const langTone = langErrors.length === 0 ? TONE.green : langErrors.length <= 2 ? TONE.amber : TONE.red;

    const counts = load ? [
        ['Characters', load.characters], ['Locations', load.locations], ['Scenes', load.scenes],
        ['Shots', load.shots], ['Transitions', load.transitions],
    ].filter(([, n]) => n !== undefined && n !== null).map(([label, n]) => `${label}: ${n}`).join(' · ') : '';

    return (
        <div className="pb-1">
            {isStale && (
                <div className="mx-4 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] leading-relaxed text-amber-800">
                    This story was edited after it was graded. Re-evaluate to grade the edited version.
                </div>
            )}

            {/* ---------------- Hygiene checks ---------------- */}
            <GroupHeader label="Hygiene checks" allOpen={allOpen(HYGIENE_CODES)} onToggle={() => toggleGroup(HYGIENE_CODES)} />
            {h ? (
                <div className="px-4 pb-4 grid items-stretch gap-2.5 md:grid-cols-3">
                    <CheckCard code="01" title="Regulation" badges={<Badge tone={statusTone(reg?.status)}>{reg?.status || '–'}</Badge>} open={!!open['01']} onToggle={() => toggle('01')}>
                        {reg?.status === 'PASS' || !reg?.reason ? <p>{PASS_LINES.regulation}</p> : <p>{reg.reason}</p>}
                        {reg?.status !== 'PASS' && reg?.regulation_cited && <Lead label="Regulation:" text={reg.regulation_cited} />}
                        {reg?.status === 'NEEDS DISCLAIMER' && reg.disclaimer_wording && <Callout label="Disclaimer to add" text={reg.disclaimer_wording} tone="amber" />}
                    </CheckCard>
                    <CheckCard code="02" title="Respectful Portrayal" badges={<Badge tone={statusTone(den?.status)}>{den?.status || '–'}</Badge>} open={!!open['02']} onToggle={() => toggle('02')}>
                        {den?.status === 'PASS' || !den?.reason ? <p>{PASS_LINES.denigration}</p> : <p>{den.reason}</p>}
                        {den?.status === 'FAIL' && <Lead label="Suggested fix:" text={den.suggested_fix} />}
                    </CheckCard>
                    <CheckCard code="03" title="Disclaimers" badges={<Badge tone={statusTone(dis?.status)}>{dis?.status || '–'}</Badge>} open={!!open['03']} onToggle={() => toggle('03')}>
                        {dis?.status === 'PASS' || !dis?.reason ? <p>{PASS_LINES.disclaimers}</p> : <p>{dis.reason}</p>}
                        {dis?.status === 'NEEDS DISCLAIMER' && dis.disclaimer_wording && <Callout label="Disclaimer to add" text={dis.disclaimer_wording} tone="amber" />}
                    </CheckCard>
                </div>
            ) : <Missing what="Hygiene checks" error={evaluation.hygieneError} />}

            {/* ---------------- Brand positioning checks ---------------- */}
            <GroupHeader label="Brand positioning checks" allOpen={allOpen(POSITIONING_CODES)} onToggle={() => toggleGroup(POSITIONING_CODES)} />
            {pos ? (
                <div className="px-4 pb-4 grid items-stretch gap-2.5 md:grid-cols-2">
                    <CheckCard code="05" title="Positioning match" badges={<Badge tone={scoreTone(fit?.score)}>{formatScore(fit?.score)}/5</Badge>} open={!!open['05']} onToggle={() => toggle('05')}>
                        <Lead label="What fits:" text={fit?.what_fits} />
                        {(fit?.what_pulls_against || []).some(Boolean) && <p className="font-semibold text-slate-700">Not covered</p>}
                        <Bullets items={fit?.what_pulls_against} />
                    </CheckCard>
                    <CheckCard
                        code="06"
                        title="Main message coverage"
                        badges={<>
                            <Badge tone={scoreTone(msg?.score)}>{formatScore(msg?.score)}/5</Badge>
                            {typeof msg?.score === 'number' && msg.score <= 2 && <Badge tone={TONE.red}>Partially covered</Badge>}
                        </>}
                        open={!!open['06']}
                        onToggle={() => toggle('06')}
                    >
                        <Lead label="What lands:" text={msg?.what_lands} />
                        {(msg?.what_is_missing || []).some(Boolean) && <p className="font-semibold text-slate-700">Not covered</p>}
                        <Bullets items={msg?.what_is_missing} />
                    </CheckCard>
                </div>
            ) : <Missing what="Brand positioning checks" error={evaluation.qualitativeError} />}

            {/* ---------------- Creative checks ---------------- */}
            <GroupHeader label="Creative checks" allOpen={allOpen(CREATIVE_CODES)} onToggle={() => toggleGroup(CREATIVE_CODES)} />
            {cr ? (
                <div className="px-4 pb-4 grid items-stretch gap-2.5 md:grid-cols-2 md:grid-rows-2">
                    <CheckCard
                        code="09"
                        title="Creative Quality"
                        className="md:row-span-2 md:col-start-2 md:row-start-1"
                        badges={<Badge tone={scoreTone(overall)}>{formatScore(overall)}/5</Badge>}
                        gist={
                            <div className="pl-[42px] pr-3 pb-2.5 space-y-1.5">
                                <Row label="Resonance with TG"><Badge tone={scoreTone(resonance)}>{formatScore(resonance)}</Badge></Row>
                                <Row label="Brand recall"><Badge tone={scoreTone(recall)}>{formatScore(recall)}</Badge></Row>
                                <div className="pt-1.5 border-t border-dashed border-slate-200 text-[12.5px] text-slate-800">
                                    Overall <strong className="tabular-nums">{formatScore(overall)}/5</strong> <span className="text-slate-500 font-normal">= average of the two</span>
                                </div>
                            </div>
                        }
                        open={!!open['09']}
                        onToggle={() => toggle('09')}
                    >
                        <Lead label="Resonance with TG:" text={cq?.resonance_with_tg?.note} />
                        <Lead label="Brand recall:" text={cq?.brand_recall?.note} />
                    </CheckCard>
                    <CheckCard
                        code="10"
                        title="Production Load"
                        className="md:col-start-1 md:row-start-1"
                        badges={<Badge tone={loadTone(load?.complexity)}>{load?.complexity || '–'}</Badge>}
                        gist={
                            <div className="pl-[42px] pr-3 pb-2.5 space-y-1.5">
                                {counts && <div className="text-[12.5px] leading-snug text-slate-600">{counts}</div>}
                                {clarity?.rating && <Row label="Visual clarity"><Badge tone={clarityTone(clarity.rating)}>{clarity.rating}</Badge></Row>}
                            </div>
                        }
                        open={!!open['10']}
                        onToggle={() => toggle('10')}
                    >
                        {load?.what_drives_the_count && load.what_drives_the_count.trim().toLowerCase() !== 'none'
                            ? <p>What&rsquo;s driving the count: {load.what_drives_the_count}</p>
                            : <p>Nothing in the script pushes the count up.</p>}
                        {(clarity?.what_is_vague || []).some(Boolean) && <p className="font-semibold text-slate-700">Hard to picture</p>}
                        <Bullets items={clarity?.what_is_vague} />
                    </CheckCard>
                    <CheckCard
                        code="12"
                        title="Language"
                        className="md:col-start-1 md:row-start-2"
                        badges={<Badge tone={langTone}>{langErrors.length === 0 ? 'No errors' : `${langErrors.length} ${langErrors.length === 1 ? 'error' : 'errors'}`}</Badge>}
                        gist={langErrors.length === 0 ? <div className="pl-[42px] pr-3 pb-2.5 text-[12.5px] leading-snug text-slate-600">No errors found.</div> : undefined}
                        open={!!open['12']}
                        onToggle={() => toggle('12')}
                    >
                        {langErrors.length === 0 ? (
                            <p>Dialogue, VO and on-screen text all read naturally in the intended language.</p>
                        ) : (
                            <ul className="space-y-2">
                                {langErrors.map((e, i) => (
                                    <li key={i} className="rounded-lg border border-slate-200 bg-white px-3 py-2 space-y-1.5">
                                        {e.written && <p className="text-slate-800"><span className="text-slate-400">Written:</span> &ldquo;{e.written}&rdquo;</p>}
                                        {e.issue && <p>{e.issue}</p>}
                                        {e.correct && <Callout label="Correct" text={e.correct} tone="green" />}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </CheckCard>
                </div>
            ) : <Missing what="Creative checks" error={evaluation.qualitativeError} />}
        </div>
    );
};

// ---------------------------------------------------------------------------
// The section
// ---------------------------------------------------------------------------

const StoryEvaluations: React.FC<StoryEvaluationsProps> = ({ pIdx, stories, isEvaluating, evaluationError, isOpen, onOpen, onEvaluate, saveStatus, onRetrySave }) => {
    const graded = useMemo(() => stories.filter(s => s.evaluation), [stories]);
    const hasGrades = graded.length > 0;
    const [activeTab, setActiveTab] = useState(0);
    useEffect(() => { setActiveTab(0); }, [pIdx]);

    const isStale = (s: EvaluationStory) => !!s.evaluation && s.evaluation.gradedScript !== scriptFingerprint(getDisplayedStory(s));
    const latest = graded.map(s => s.evaluation!.evaluatedAt).sort().pop();
    const current = graded[Math.min(activeTab, graded.length - 1)];

    const onTabKey = (e: React.KeyboardEvent) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const n = graded.length;
        setActiveTab(t => (t + (e.key === 'ArrowRight' ? 1 : n - 1)) % n);
    };

    return (
        <div className="mt-8 pt-6 border-t border-slate-200">
            {/* Trigger */}
            <div className="flex flex-wrap items-center gap-3">
                <button
                    type="button"
                    onClick={onEvaluate}
                    disabled={isEvaluating || stories.length === 0}
                    className="px-5 py-2.5 bg-emerald-700 text-white text-sm font-bold rounded-lg shadow-sm hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-500 transition-colors flex items-center gap-2"
                >
                    {isEvaluating && <span className="loader border-white border-t-transparent w-4 h-4"></span>}
                    {isEvaluating ? 'Evaluating stories...' : hasGrades && isOpen ? 'Re-evaluate all stories' : 'Evaluate all stories'}
                </button>
                <span className="text-[12.5px] text-slate-500">
                    {isEvaluating
                        ? `Grading ${stories.length} ${stories.length === 1 ? 'story' : 'stories'}. This takes about a minute; keep this tab open.`
                        : `Grades the ${stories.length === 1 ? 'story' : `${stories.length} stories`} in this pillar as they are on screen, edits included.`}
                </span>
                {hasGrades && !isOpen && !isEvaluating && (
                    <button type="button" onClick={onOpen} className="text-[12.5px] font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-2">
                        Show last evaluation
                    </button>
                )}
            </div>
            {evaluationError && !isEvaluating && (
                <p className="mt-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2" role="alert">{evaluationError}</p>
            )}

            {/* Results */}
            {isOpen && hasGrades && current && (
                <div className="mt-6 animate-fade-in">
                    <h3 className="text-xl font-bold text-slate-800 mb-1">Evaluations</h3>
                    <p className="text-sm text-slate-500 mb-5">
                        Pick a story to see how it scored. Only one story is shown at a time.{' '}
                        {latest && <span className="text-slate-400">Graded {formatGradedAt(latest)}.</span>}{' '}
                        {saveStatus === 'saving' && <span className="text-slate-400">Saving to records…</span>}
                        {saveStatus === 'saved' && <span className="text-emerald-700">Saved to records.</span>}
                        {saveStatus === 'failed' && (
                            <span className="text-amber-700">
                                Couldn&rsquo;t save to records.{' '}
                                {onRetrySave && (
                                    <button type="button" onClick={onRetrySave} className="font-semibold underline underline-offset-2 hover:text-amber-800">Try again</button>
                                )}
                            </span>
                        )}
                    </p>
                    <div className="relative">
                        <div role="tablist" aria-label="Story evaluations" className="flex flex-wrap gap-2 -mb-px" onKeyDown={onTabKey}>
                            {graded.map((s, i) => {
                                const selected = s === current;
                                return (
                                    <button
                                        key={`${s.pIdx}-${s.sIdx}`}
                                        type="button"
                                        role="tab"
                                        aria-selected={selected}
                                        tabIndex={selected ? 0 : -1}
                                        onClick={() => setActiveTab(i)}
                                        className={`flex flex-col gap-0.5 text-left px-3.5 py-2.5 rounded-t-xl border transition-colors ${selected
                                            ? 'bg-white border-slate-200 border-b-white border-t-2 border-t-emerald-700 text-slate-800 relative z-10'
                                            : 'bg-slate-50 border-slate-200 border-b-transparent text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}
                                    >
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{s.pillarName}</span>
                                        <span className="text-sm font-bold flex items-center gap-2">
                                            {titleCase(s.genre) || s.title || s.evaluation!.story_title || `Story ${s.sIdx + 1}`}
                                            {isStale(s) && <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Edited</span>}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <div role="tabpanel" className="bg-white border border-slate-200 rounded-b-xl rounded-tr-xl shadow-sm overflow-hidden">
                            <EvaluationPanel key={`${current.pIdx}-${current.sIdx}-${current.evaluation!.evaluatedAt}`} evaluation={current.evaluation!} isStale={isStale(current)} />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StoryEvaluations;
