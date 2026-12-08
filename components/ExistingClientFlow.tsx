import React from 'react';
import { Language, MultilingualText } from '../types';
import { TranslatedText } from './FormElements.tsx';
import { existingClientTranslations as t } from '../data/existingClientTranslations';

export type RepeatCategory = 'fmcg' | 'industrial' | 'lifestyle' | 'retail' | 'healthcare';

/** State of the repeat campaign flow for an existing client. Kept in App and in localStorage. */
export interface RepeatFlowState {
    brandName: string;
    lastSessionDate: string;
    lastSalesperson: string;
    previousSessionId: string | null;
    previousExecutionId: string;
    /** The last campaign's positioning text; empty when none was saved. */
    previousPositioning: string;
    /**
     * Stage 1: 'positioning' → the checklist; 'editing' → a change was ticked and the full form is open.
     * Stage 2: 'objectives' → the ad objective questions, locked unless "Yes", then the form's last section
     * (salesperson details; pack images only when the description is generated). Nothing is sent before the end
     * of stage 2. A changed brand → "Generate Description" → 'description': the new description shows under the
     * form, with "Go to Worlds Stage" under it. Then 'done' → the description and the old worlds show. A brand that
     * remains the same goes straight to 'done' with "Go to Worlds Stage".
     */
    step: 'positioning' | 'editing' | 'objectives' | 'description' | 'done';
    same: boolean;
    audience: boolean;
    promise: boolean;
    others: boolean;
    /** With "Others": the questions (displayed numbers) ticked "Changed" in the form. */
    changedQuestions?: string[];
    objectivesChanged: boolean | null;
    /**
     * The old worlds are on screen but not yet in the new session's Worlds column. They're saved
     * (save_repeat_worlds) with Save Rankings; regenerating worlds replaces them, so nothing is saved then.
     */
    oldWorldsPending?: boolean;
    /**
     * A repeat campaign opened again (Continue a repeat campaign): the salesperson's answers, rebuilt from the
     * row, shown read-only with the form open and the changed questions highlighted. The form stays editable.
     */
    review?: boolean;
    /** Stage 1, before answering: the form filled last time is unfolded below the card, read-only. */
    showOldForm?: boolean;
}

/**
 * Rebuilds what the salesperson answered from a repeat campaign row's "Positioning Change" and "Objectives
 * Changed" columns. Null when the row has no Positioning Change (e.g. a positioning regenerated later).
 * `positioning` is the row's positioning: shown as the kept one only when it stayed the same.
 */
export const repeatFlowFromRow = (
    row: Record<string, any>,
    info: { brandName: string; date: string; salesperson: string; executionId: string; positioning: string },
): RepeatFlowState | null => {
    const change = String(row['Positioning Change'] || '').trim();
    if (!change) return null;
    const same = change === 'Same';
    const othersMatch = change.match(/Others\s*\(([^)]*)\)/);
    const objectives = String(row['Objectives Changed'] || '').trim();
    return {
        brandName: info.brandName,
        lastSessionDate: info.date,
        lastSalesperson: info.salesperson,
        previousSessionId: row['Previous Session ID'] || null,
        previousExecutionId: info.executionId,
        previousPositioning: same ? info.positioning : '',
        step: 'done',
        same,
        audience: !same && change.includes('Target audience'),
        promise: !same && change.includes('Promise of the brand'),
        others: !same && /\bOthers\b/.test(change),
        changedQuestions: othersMatch ? othersMatch[1].split(',').map(q => q.trim()).filter(Boolean) : [],
        objectivesChanged: objectives === 'Yes' ? true : objectives === 'No' ? false : null,
        review: true,
    };
};

/**
 * What the salesperson said changed, for the Airtable columns "Positioning Change", "Objectives Changed" and
 * "Previous Session ID". Always in English. Sent with the repeat campaign's positioning call, at the end of
 * stage 2, so both answers are known.
 */
export const repeatChangesFields = (flow: RepeatFlowState) => {
    const others = flow.changedQuestions?.length ? `Others (${flow.changedQuestions.join(', ')})` : 'Others';
    const ticked = [
        flow.audience && 'Target audience',
        flow.promise && 'Promise of the brand',
        flow.others && others,
    ].filter(Boolean) as string[];
    return {
        positioning_change: flow.same ? 'Same' : ticked.join(', '),
        objectives_changed: flow.objectivesChanged === null ? '' : flow.objectivesChanged ? 'Yes' : 'No',
        previous_session_id: flow.previousSessionId || '',
    };
};

/** The questions to highlight in the form at stage 1: those the ticked changes point at, plus "Others" ticks. */
export const repeatHighlightQuestions = (flow: RepeatFlowState, category: RepeatCategory): string[] => {
    const map = REPEAT_QUESTION_MAP[category];
    return [
        ...(flow.audience ? map.audience : []),
        ...(flow.promise ? map.promise : []),
        ...(flow.others ? flow.changedQuestions || [] : []),
    ];
};

/**
 * The questions each change opens the form at, in the numbers the forms DISPLAY (the `qIndex` of each
 * Label), not the keys in data/<category>/section*.ts. Confirmed with Siddhi on 2 Dec 2026.
 */
export const REPEAT_QUESTION_MAP: Record<RepeatCategory, { audience: string[]; promise: string[]; objectives: string[] }> = {
    fmcg: { audience: ['3A1', '3A2', '3B', '3.3'], promise: ['2.2', '2.3', '5.1', '5.2'], objectives: ['7.3', '7.4', '7.5'] },
    industrial: { audience: ['3.1', '3.2', '3.3', '3.4'], promise: ['2.2', '2.3', '4.1', '4.2'], objectives: ['6.3', '6.4', '6.5A', '6.5B', '6.6'] },
    lifestyle: { audience: ['3A1', '3B', '3.3'], promise: ['3A2', '5.1', '5.2', '5.3'], objectives: ['7.3', '7.4'] },
    retail: { audience: ['3.1', '3.3', '3.4'], promise: ['3.2', '5.1', '5.2', '5.3'], objectives: ['7.3', '7.4', '7.5'] },
    healthcare: { audience: ['3.1', '3.3', '3.4'], promise: ['3.2', '4.1', '4.2', '4.3'], objectives: ['6.3', '6.4'] },
};

/** The previous ad objective answers, read from the same payload the app sends to n8n. */

const PositioningText: React.FC<{ text: string }> = ({ text }) => (
    <p className="text-[15px] text-slate-700 leading-relaxed">
        {text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
            part.startsWith('**') && part.endsWith('**')
                ? <strong key={i} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>
                : <React.Fragment key={i}>{part}</React.Fragment>
        )}
    </p>
);

const CheckRow: React.FC<{ checked: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }> = ({ checked, disabled, onClick, children }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-pressed={checked}
        className={`w-full flex items-center gap-3 text-left p-3 rounded-lg border transition-all ${checked ? 'border-indigo-400 bg-indigo-50 shadow-sm' : 'border-slate-200 bg-white hover:bg-slate-50'} disabled:opacity-60 disabled:cursor-not-allowed`}
    >
        <span className={`w-5 h-5 rounded border flex items-center justify-center flex-shrink-0 ${checked ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 bg-white'}`}>
            {checked && (
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={4}><path d="M4 12l6 6L20 6" /></svg>
            )}
        </span>
        <span className="text-[15px] font-medium text-slate-800">{children}</span>
    </button>
);

const GUIDE_SEEN_KEY = 'sparq_repeatGuideSeen';

/** Each client situation and the steps to follow, in the order the flow asks for them. */
const GUIDE_SCENARIOS: { title: MultilingualText; steps: MultilingualText[]; note?: MultilingualText }[] = [
    { title: t.guideFresh, steps: [t.optSame, t.guideObjectivesNo, t.continueSamePositioning] },
    { title: t.guideNewObjectives, steps: [t.optSame, t.guideObjectivesYes, t.continueSamePositioning] },
    { title: t.guideBrandChanged, steps: [t.guideTickChange, t.guideEditForm, t.guideObjectivesNo, t.guidePictures, t.generateNewPositioning, t.continueSamePositioning] },
    { title: t.guideBothChanged, steps: [t.guideTickChange, t.guideEditForm, t.guideObjectivesYes, t.guidePictures, t.generateNewPositioning, t.continueSamePositioning] },
    { title: t.guideSameCharacters, steps: [t.guideRemarks], note: t.guideRemarksNote },
];

/** "Not sure what to do?": the client situations and their steps. Open the first time, folded after that. */
const ScenarioGuide: React.FC<{ lang: Language }> = ({ lang }) => {
    const [open, setOpen] = React.useState(() => {
        try { return !localStorage.getItem(GUIDE_SEEN_KEY); } catch { return true; }
    });
    React.useEffect(() => {
        try { localStorage.setItem(GUIDE_SEEN_KEY, '1'); } catch { /* private mode: it just opens every time */ }
    }, []);

    return (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl shadow-sm">
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                aria-expanded={open}
                className="w-full flex items-center gap-2 px-5 py-3 text-left"
            >
                <span className="w-6 h-6 rounded-full bg-amber-500 text-white text-sm font-bold flex items-center justify-center flex-shrink-0">?</span>
                <span className="flex-1 text-[15px] font-semibold text-amber-900"><TranslatedText lang={lang} text={t.guideTitle} /></span>
                <svg className={`w-5 h-5 text-amber-700 transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" /></svg>
            </button>
            {open && (
                <ol className="px-5 pb-4 space-y-3 animate-fade-in">
                    {GUIDE_SCENARIOS.map((scenario, i) => (
                        <li key={i} className="bg-white border border-amber-100 rounded-xl p-3">
                            <div className="flex items-baseline gap-1.5 text-sm font-semibold text-slate-900 mb-2">
                                <span className="text-amber-700">{i + 1}.</span>
                                <TranslatedText lang={lang} text={scenario.title} />
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                                {scenario.steps.map((step, j) => (
                                    <React.Fragment key={j}>
                                        {j > 0 && <span className="text-slate-400 text-sm" aria-hidden="true">→</span>}
                                        <span className="text-[13px] text-slate-700 bg-slate-50 border border-slate-200 rounded-full px-2.5 py-1">
                                            <TranslatedText lang={lang} text={step} className="inline" />
                                        </span>
                                    </React.Fragment>
                                ))}
                            </div>
                            {scenario.note && (
                                <p className="mt-2 text-[13px] text-slate-500"><TranslatedText lang={lang} text={scenario.note} /></p>
                            )}
                        </li>
                    ))}
                </ol>
            )}
        </div>
    );
};

interface ExistingClientFlowProps {
    lang: Language;
    flow: RepeatFlowState;
    onChange: (patch: Partial<RepeatFlowState>) => void;
    /** Stage 1 "Continue": "remains the same" → stage 2; a change → the full form opens, highlighted. */
    onConfirmPositioning: () => void;
    /** Stage 1, a change: the button under the form once the changes are made → stage 2. */
    onToObjectives: () => void;
    /** End of stage 2, positioning the same: records the kept positioning in the new session. */
    onKeepPositioning: () => void;
    /** End of stage 2, positioning changed: generates the new positioning. */
    onGeneratePositioning: () => void;
    isBusy: boolean;
    busyText?: MultilingualText;
    error: string | null;
}

/** Is the positioning kept? Only when "remains the same" is ticked and there is an old positioning to keep. */
const isPositioningSame = (flow: RepeatFlowState) => flow.same && !!(flow.previousPositioning || '').trim();

const ExistingClientFlow: React.FC<Pick<ExistingClientFlowProps, 'lang' | 'flow' | 'onChange' | 'onConfirmPositioning' | 'isBusy'>> = ({
    lang, flow, onChange, onConfirmPositioning, isBusy
}) => {
    const previousPositioning = flow.previousPositioning || '';
    const hasPreviousPositioning = !!previousPositioning.trim();
    const anyChange = flow.audience || flow.promise || flow.others;
    const positioningSame = isPositioningSame(flow);
    const step1Answered = positioningSame || anyChange;
    const checklistOpen = flow.step === 'positioning';
    const done = flow.step === 'done';
    // A description has been generated (or kept): stage 1 can't be reopened any more.
    const pastQuestions = done || flow.step === 'description';

    const toggleSame = () => onChange({ same: !flow.same, audience: false, promise: false, others: false });
    const toggleChange = (key: 'audience' | 'promise' | 'others') => onChange({ same: false, [key]: !flow[key] } as Partial<RepeatFlowState>);

    return (
        <div id="repeat-flow" className="mb-8 space-y-4 animate-fade-in">
            {/* Client strip */}
            <div className="bg-white border border-slate-200 rounded-2xl px-5 py-4 shadow-sm flex flex-wrap items-center gap-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md px-2 py-1">
                    <TranslatedText lang={lang} text={t.flowTitle} />
                </span>
                <b className="text-lg font-semibold text-slate-900">{flow.brandName}</b>
                <span className="ml-auto text-xs text-slate-500 text-right">
                    <TranslatedText lang={lang} text={flow.review ? t.thisCampaign : t.lastSession} className="inline" />: <strong>{flow.lastSessionDate || '—'}</strong>
                    {flow.lastSalesperson ? <> · {flow.lastSalesperson}</> : null}
                </span>
            </div>

            {flow.review && (
                <p className="text-[13px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-xl p-3">
                    <TranslatedText lang={lang} text={t.reviewIntro} />
                </p>
            )}

            <ScenarioGuide lang={lang} />

            {/* Stage 1: brand positioning */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm">
                <h2 className="text-xl font-semibold text-slate-900 mb-3"><TranslatedText lang={lang} text={t.step1Title} /></h2>
                {hasPreviousPositioning ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                        <PositioningText text={previousPositioning} />
                    </div>
                ) : (
                    flow.review ? (
                        <p className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3"><TranslatedText lang={lang} text={t.reviewNoOldPositioning} /></p>
                    ) : (
                        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3"><TranslatedText lang={lang} text={t.noPreviousPositioning} /></p>
                    )
                )}

                <p className="mt-5 mb-3 text-[15px] font-medium text-slate-900"><TranslatedText lang={lang} text={t.step1Question} /></p>
                <div className="space-y-2">
                    <CheckRow checked={positioningSame} disabled={!hasPreviousPositioning || !checklistOpen} onClick={toggleSame}>
                        <TranslatedText lang={lang} text={t.optSame} />
                    </CheckRow>
                    <CheckRow checked={flow.audience} disabled={!checklistOpen} onClick={() => toggleChange('audience')}>
                        <TranslatedText lang={lang} text={t.optAudience} />
                    </CheckRow>
                    <CheckRow checked={flow.promise} disabled={!checklistOpen} onClick={() => toggleChange('promise')}>
                        <TranslatedText lang={lang} text={t.optPromise} />
                    </CheckRow>
                    <CheckRow checked={flow.others} disabled={!checklistOpen} onClick={() => toggleChange('others')}>
                        <TranslatedText lang={lang} text={t.optOthers} />
                    </CheckRow>
                </div>

                {checklistOpen ? (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        <button
                            type="button"
                            onClick={() => onChange({ showOldForm: !flow.showOldForm })}
                            aria-expanded={!!flow.showOldForm}
                            className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-800"
                        >
                            <svg className={`w-4 h-4 transition-transform ${flow.showOldForm ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" /></svg>
                            <TranslatedText lang={lang} text={flow.showOldForm ? t.hideOldForm : t.viewOldForm} />
                        </button>
                        <button
                            type="button"
                            onClick={onConfirmPositioning}
                            disabled={!step1Answered}
                            className="px-6 py-2.5 bg-indigo-600 text-white text-sm font-medium rounded-md shadow-sm hover:bg-indigo-700 disabled:bg-slate-300"
                        >
                            <TranslatedText lang={lang} text={t.continue} />
                        </button>
                    </div>
                ) : (
                    <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
                        {flow.step === 'editing' ? (
                            <div className="flex-1 min-w-[240px] space-y-2">
                                <p className="text-[13px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-xl p-3">
                                    <TranslatedText lang={lang} text={t.step1ChangeHint} />
                                </p>
                                {flow.others && (
                                    <p className="text-[13px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-xl p-3">
                                        <TranslatedText lang={lang} text={t.othersHint} />
                                    </p>
                                )}
                            </div>
                        ) : <span />}
                        {!pastQuestions && !isBusy && (
                            <button type="button" onClick={() => onChange({ step: 'positioning' })} className="text-sm font-semibold text-indigo-600 hover:text-indigo-800">
                                <TranslatedText lang={lang} text={t.changeAnswer} />
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* Stage 2: ad objectives. The questions themselves are the form's, shown under this card. */}
            {(flow.step === 'objectives' || pastQuestions) && (
                <div id="repeat-objectives" className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm animate-fade-in">
                    <h2 className="text-xl font-semibold text-slate-900 mb-3"><TranslatedText lang={lang} text={t.step2Title} /></h2>
                    <p className="mb-3 text-[15px] font-medium text-slate-900"><TranslatedText lang={lang} text={t.step2Question} /></p>
                    <div className="flex gap-3">
                        {[true, false].map(choice => (
                            <button
                                key={String(choice)}
                                type="button"
                                disabled={done || isBusy}
                                onClick={() => onChange({ objectivesChanged: choice })}
                                aria-pressed={flow.objectivesChanged === choice}
                                className={`min-w-[88px] px-5 py-2 rounded-full text-sm font-medium border transition-all ${flow.objectivesChanged === choice ? 'bg-neutral-900 text-white border-neutral-900 shadow-sm' : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-400'} disabled:opacity-60`}
                            >
                                <TranslatedText lang={lang} text={choice ? t.yes : t.no} />
                            </button>
                        ))}
                    </div>
                    {!done && (
                        <p className="mt-3 text-[13px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-xl p-3">
                            <TranslatedText lang={lang} text={flow.objectivesChanged === true ? t.step2ChangeHint : t.step2LockedHint} />
                        </p>
                    )}
                </div>
            )}
        </div>
    );
};

/**
 * The button under the form that ends a stage: "Continue to ad objectives" at stage 1 (form open for the
 * changes), then at the end of stage 2 (under the salesperson details) "Go to Worlds Stage" when the brand
 * remains the same, or "Generate Description" when it changed (pressed again, it generates again). It replaces
 * the form's own Generate button, which is hidden while the flow runs.
 */
export const RepeatFlowAction: React.FC<Pick<ExistingClientFlowProps, 'lang' | 'flow' | 'onToObjectives' | 'onKeepPositioning' | 'onGeneratePositioning' | 'isBusy' | 'busyText' | 'error'> & {
    /** Scrolls back to the ad objectives question. */
    onGoToQuestions: () => void;
}> = ({ lang, flow, onToObjectives, onKeepPositioning, onGeneratePositioning, isBusy, busyText, error, onGoToQuestions }) => {
    if (flow.step === 'editing') {
        return (
            <button
                type="button"
                onClick={onToObjectives}
                className="w-full px-6 py-3 bg-indigo-600 text-white text-base font-medium rounded-md shadow hover:bg-indigo-700"
            >
                <TranslatedText lang={lang} text={t.continueToObjectives} />
            </button>
        );
    }
    if (flow.step !== 'objectives' && flow.step !== 'description') return null;
    if (flow.objectivesChanged === null) {
        return (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-indigo-50 border border-indigo-200 rounded-xl p-4">
                <p className="text-[13px] text-indigo-800 flex-1 min-w-[240px]"><TranslatedText lang={lang} text={t.answerFirst} /></p>
                <button type="button" onClick={onGoToQuestions} className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-md shadow-sm hover:bg-indigo-700">
                    <TranslatedText lang={lang} text={t.goToQuestions} />
                </button>
            </div>
        );
    }
    const keep = isPositioningSame(flow);
    return (
        <>
            {error &&<p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md p-3 mb-3">{error}</p>}
            <button
                type="button"
                onClick={keep ? onKeepPositioning : onGeneratePositioning}
                disabled={isBusy}
                className="w-full px-6 py-3 bg-green-600 text-white text-base font-medium rounded-md shadow hover:bg-green-700 disabled:bg-slate-400 flex items-center justify-center gap-2"
            >
                {isBusy && <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white" role="status" />}
                {isBusy && busyText
                    ? <TranslatedText lang={lang} text={busyText} />
                    : <TranslatedText lang={lang} text={keep ? t.continueSamePositioning : t.generateNewPositioning} />}
            </button>
        </>
    );
};

/** A changed brand, once the new description shows under the form: the button under the description. */
export const RepeatGoToWorlds: React.FC<{ lang: Language; onClick: () => void; disabled?: boolean }> = ({ lang, onClick, disabled }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="mt-6 w-full px-6 py-3 bg-green-600 text-white text-base font-medium rounded-md shadow hover:bg-green-700 disabled:bg-slate-400"
    >
        <TranslatedText lang={lang} text={t.continueSamePositioning} />
    </button>
);

export default ExistingClientFlow;
