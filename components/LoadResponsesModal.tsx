import React, { useState, useEffect, useMemo } from 'react';
import { Language, PastSubmission, MultilingualText } from '../types';
import { translations } from '../data/translations';
import { existingClientTranslations } from '../data/existingClientTranslations';
import { TranslatedText } from './FormElements.tsx';

/** Which rows the list shows: every row, repeat campaigns only, or new clients only (the rows without the tag). */
export type ResponseFilter = 'all' | 'repeat' | 'new';

interface LoadResponsesModalProps {
    isOpen: boolean;
    onClose: () => void;
    onLoad: (submission: PastSubmission) => void;
    lang: Language;
    regions: readonly string[];
    regionSalespersons: Record<string, string[]>;
    selectedRegion: string;
    selectedSalesperson: string;
    searchResults: PastSubmission[];
    isLoadingUsers: boolean;
    isSearching: boolean;
    isLoadingFullSubmission: boolean;
    error: string | null;
    searchDiscussions: (date: string, salesperson: string, category: string) => void;
    category?: 'fmcg' | 'industrial' | 'lifestyle' | 'retail' | 'healthcare' | null;
    /** Existing clients reuse this modal with their own title and button text. */
    title?: MultilingualText;
    loadLabel?: MultilingualText;
    /** The filter the list opens on (script accounts open the Existing client list on Repeat). */
    defaultFilter?: ResponseFilter;
    /**
     * The filter choices shown. With one choice (Load Past Responses under New client: ['new']) there are no filter
     * buttons and the list shows only those entries.
     */
    filterOptions?: ResponseFilter[];
    /**
     * The buttons for the selected entry, when they depend on it (the Existing client list: a salesperson's Repeat
     * entry gets "Open this campaign" and "Start a new campaign from it"). The first is the main button. Without it,
     * one button with loadLabel calls onLoad.
     */
    actionsFor?: (submission: PastSubmission) => { label: MultilingualText; onLoad: () => void }[];
}

const FILTERS: { key: ResponseFilter; label: MultilingualText }[] = [
    { key: 'all', label: existingClientTranslations.filterAll },
    { key: 'repeat', label: existingClientTranslations.filterRepeat },
    { key: 'new', label: existingClientTranslations.filterNew },
];

const fieldClass = "mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none ring-neutral-300 focus:ring-2 bg-white";
const labelClass = "block text-sm font-medium text-neutral-700";

const LoadResponsesModal: React.FC<LoadResponsesModalProps> = ({
    isOpen, onClose, onLoad, lang, regions, regionSalespersons,
    selectedRegion, selectedSalesperson, searchResults,
    isLoadingUsers, isSearching, isLoadingFullSubmission, error, searchDiscussions, category, title, loadLabel,
    defaultFilter = 'all', filterOptions = ['all', 'repeat', 'new'], actionsFor
}) => {
    const filters = FILTERS.filter(f => filterOptions.includes(f.key));
    const showFilters = filters.length > 1;
    const [searchDate, setSearchDate] = useState('');
    const [searchRegion, setSearchRegion] = useState(selectedRegion || '');
    const [searchSalesperson, setSearchSalesperson] = useState(selectedSalesperson || '');
    const [searchCategory, setSearchCategory] = useState<'fmcg' | 'industrial' | 'lifestyle' | 'retail' | 'healthcare' | ''>('');
    const [selectedSubmissionId, setSelectedSubmissionId] = useState<string | null>(null);
    const [filter, setFilter] = useState<ResponseFilter>(defaultFilter);
    const [query, setQuery] = useState('');

    useEffect(() => {
        if (isOpen) {
            setSelectedSubmissionId(null);
            // Default to current selections when opening
            setSearchCategory(category || ''); // Requirement: select first
            setSearchRegion(selectedRegion || '');
            setSearchSalesperson(selectedSalesperson || '');
            setFilter(defaultFilter);
            setQuery('');
        } else {
            setSearchDate('');
        }
    }, [isOpen, selectedRegion, selectedSalesperson, category, defaultFilter]);

    // The filter and the search box only narrow the results already fetched: no extra call.
    const counts = useMemo(() => ({
        all: searchResults.length,
        repeat: searchResults.filter(r => r.isRepeat).length,
        new: searchResults.filter(r => !r.isRepeat).length,
    }), [searchResults]);

    const visibleResults = useMemo(() => {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        return searchResults.filter(r => {
            if (filter === 'repeat' && !r.isRepeat) return false;
            if (filter === 'new' && r.isRepeat) return false;
            if (!words.length) return true;
            const haystack = [r.brandName, r.salesperson, r.region, r.timestamp].filter(Boolean).join(' ').toLowerCase();
            return words.every(w => haystack.includes(w));
        });
    }, [searchResults, filter, query]);

    const selectedSubmission = visibleResults.find(r => r.executionId === selectedSubmissionId) || null;

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault();
        if (!searchCategory) return;
        setSelectedSubmissionId(null);
        searchDiscussions(searchDate, searchSalesperson, searchCategory);
    };

    const modalTranslations = translations.loadResponsesModal;
    // The buttons under the list: one by default, or what actionsFor gives for the selected entry.
    const actions = selectedSubmission && actionsFor
        ? actionsFor(selectedSubmission)
        : [{ label: loadLabel || modalTranslations.useThisResponse, onLoad: () => { if (selectedSubmission) onLoad(selectedSubmission); } }];
    const [clickedAction, setClickedAction] = useState(0);

    if (!isOpen) return null;

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="bg-white p-6 rounded-lg shadow-xl max-w-6xl w-full h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
                <div className="flex justify-between items-center mb-4">
                    <h3 className="text-xl font-bold text-slate-800"><TranslatedText lang={lang} text={title || modalTranslations.title} /></h3>
                    <button onClick={onClose} className="p-1 -m-1 text-3xl leading-none text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-full">&times;</button>
                </div>

                <div className="flex flex-col lg:flex-row gap-4 mb-4">
                    {/* Category + date, then region + salesperson, then Find Responses */}
                    <form onSubmit={handleSearch} className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 border rounded-lg bg-slate-50">
                        <div>
                            <label htmlFor="search-category" className={labelClass}><TranslatedText lang={lang} text={modalTranslations.categoryLabel} /></label>
                            <select
                                id="search-category"
                                value={searchCategory}
                                onChange={(e) => setSearchCategory(e.target.value as any)}
                                className={fieldClass}
                                required
                            >
                                <option value="">Select Category...</option>
                                <option value="fmcg">{modalTranslations.fmcgOption[lang]}</option>
                                <option value="industrial">{modalTranslations.industrialOption[lang]}</option>
                                <option value="lifestyle">Lifestyle</option>
                                <option value="retail">Organised Retail</option>
                                <option value="healthcare">Healthcare and Hospitals</option>
                            </select>
                        </div>
                        <div>
                            <label htmlFor="search-date" className={labelClass}>Date <span className="text-slate-400 font-normal">(optional)</span></label>
                            <input
                                id="search-date"
                                type="date"
                                value={searchDate}
                                onChange={(e) => setSearchDate(e.target.value)}
                                className={fieldClass}
                            />
                        </div>
                        <div>
                            <label htmlFor="search-region" className={labelClass}><TranslatedText lang={lang} text={modalTranslations.regionLabel} /></label>
                            <select
                                id="search-region"
                                value={searchRegion}
                                onChange={(e) => {
                                    setSearchRegion(e.target.value);
                                    setSearchSalesperson('');
                                }}
                                className={fieldClass}
                            >
                                <option value="">{modalTranslations.regionPlaceholder[lang]}</option>
                                {regions.map(r => <option key={r} value={r}>{r}</option>)}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="search-salesperson" className={labelClass}><TranslatedText lang={lang} text={modalTranslations.salespersonLabel} /></label>
                            <select
                                id="search-salesperson"
                                value={searchSalesperson}
                                onChange={(e) => setSearchSalesperson(e.target.value)}
                                className={fieldClass}
                                disabled={isLoadingUsers || !searchRegion}
                            >
                                <option value="">{modalTranslations.salespersonPlaceholder[lang]}</option>
                                {searchRegion && regionSalespersons[searchRegion]?.map(sp => (
                                    <option key={sp} value={sp}>{sp}</option>
                                ))}
                            </select>
                        </div>
                        <div className="sm:col-span-2">
                            <button type="submit" disabled={isSearching || !searchCategory || (!searchDate && !searchSalesperson)} className="w-full px-6 py-2 bg-indigo-600 text-white text-sm font-medium rounded-md hover:bg-indigo-700 disabled:bg-slate-400">
                                <TranslatedText lang={lang} text={modalTranslations.findResponses} />
                            </button>
                        </div>
                    </form>

                    {/* All / Repeat / New, beside the search fields */}
                    {showFilters && (
                    <div className="lg:w-56 p-4 border rounded-lg bg-slate-50" role="radiogroup">
                        <p className={labelClass}><TranslatedText lang={lang} text={existingClientTranslations.filterLabel} /></p>
                        <div className="mt-1 flex lg:flex-col gap-2">
                            {filters.map(f => (
                                <button
                                    key={f.key}
                                    type="button"
                                    role="radio"
                                    aria-checked={filter === f.key}
                                    onClick={() => setFilter(f.key)}
                                    className={`flex-1 flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-sm font-medium transition-colors ${filter === f.key ? 'bg-neutral-900 border-neutral-900 text-white' : 'bg-white border-neutral-300 text-neutral-700 hover:border-neutral-400'}`}
                                >
                                    <TranslatedText lang={lang} text={f.label} />
                                    <span className={`text-xs ${filter === f.key ? 'text-white/70' : 'text-slate-400'}`}>{counts[f.key]}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                    )}
                </div>

                {/* Search inside the results */}
                <div className="relative mb-4">
                    <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2 9a7 7 0 1112.45 4.39l3.08 3.08a.75.75 0 11-1.06 1.06l-3.08-3.08A7 7 0 012 9z" clipRule="evenodd" /></svg>
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={existingClientTranslations.searchResults[lang] || existingClientTranslations.searchResults.en}
                        className="w-full rounded-md border border-neutral-300 pl-9 pr-3 py-2 text-sm outline-none ring-neutral-300 focus:ring-2"
                    />
                </div>

                <div className="flex-grow overflow-y-auto pr-2 -mr-2">
                    {isSearching && (
                        <div className="text-center p-8 text-slate-500">
                            <div className="loader mx-auto mb-2"></div>
                            <TranslatedText lang={lang} text={modalTranslations.fetchingResponses} />
                        </div>
                    )}
                    {!isSearching && error && (
                        <div className="p-4 bg-red-100 border border-red-400 text-red-700 rounded-md">
                            <strong className="font-bold"><TranslatedText lang={lang} text={translations.errorTitle} />: </strong>
                            <span className="block sm:inline">{error}</span>
                        </div>
                    )}
                    {!isSearching && !error && searchResults.length === 0 && (
                        <div className="text-center p-8 text-slate-500">
                            <TranslatedText lang={lang} text={modalTranslations.noResponsesFound} />
                        </div>
                    )}
                    {!isSearching && !error && searchResults.length > 0 && visibleResults.length === 0 && (
                        <div className="text-center p-8 text-slate-500">
                            {/* With no filter buttons and nothing typed, the hidden rows aren't this list's: "no responses". */}
                            <TranslatedText lang={lang} text={showFilters || query.trim() ? existingClientTranslations.noMatches : modalTranslations.noResponsesFound} />
                        </div>
                    )}
                    {!isSearching && !error && visibleResults.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                            {visibleResults.map(result => (
                                <div
                                    key={result.executionId}
                                    onClick={() => setSelectedSubmissionId(result.executionId)}
                                    className={`px-3 py-2.5 border rounded-lg cursor-pointer transition-all ${selectedSubmissionId === result.executionId ? 'bg-indigo-50 border-indigo-400 shadow-md' : 'bg-white hover:bg-slate-50'}`}
                                >
                                    <div className="flex items-start gap-2.5">
                                        <input
                                            type="radio"
                                            name="submission-selection"
                                            id={`submission-${result.executionId}`}
                                            checked={selectedSubmissionId === result.executionId}
                                            onChange={() => setSelectedSubmissionId(result.executionId)}
                                            className="mt-1 h-4 w-4 text-indigo-600 border-gray-300 focus:ring-indigo-500"
                                        />
                                        <label htmlFor={`submission-${result.executionId}`} className="flex-1 min-w-0 cursor-pointer">
                                            <p className="font-semibold text-slate-800 flex items-center gap-2 flex-wrap text-sm">
                                                <span className="truncate">{result.brandName || 'Untitled'}</span>
                                                {result.isRepeat && (
                                                    <span className="text-[10px] font-bold uppercase tracking-wide text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5">
                                                        <TranslatedText lang={lang} text={existingClientTranslations.repeatTag} />
                                                    </span>
                                                )}
                                            </p>
                                            <p className="mt-1 text-xs text-slate-500 truncate">
                                                {result.timestamp || 'N/A'}{result.salesperson ? ` · ${result.salesperson}` : ''}
                                            </p>
                                        </label>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="mt-4 flex-shrink-0 flex flex-col sm:flex-row gap-3">
                    {actions.map((action, i) => (
                    <button
                        key={i}
                        onClick={() => { setClickedAction(i); action.onLoad(); }}
                        disabled={!selectedSubmission || isLoadingFullSubmission}
                        className={`flex-1 px-8 py-3 font-medium rounded-md shadow flex justify-center items-center ${i === 0
                            ? 'bg-green-600 text-white hover:bg-green-700 disabled:bg-slate-400'
                            : 'bg-white text-green-700 border border-green-600 hover:bg-green-50 disabled:border-slate-300 disabled:text-slate-400'}`}
                    >
                        {isLoadingFullSubmission && clickedAction === i ? (
                            <div
                                className={`animate-spin rounded-full h-5 w-5 border-b-2 ${i === 0 ? 'border-white' : 'border-green-600'}`}
                                role="status"
                                aria-live="polite"
                            >
                                <span className="sr-only">Loading...</span>
                            </div>
                        ) : (
                            <TranslatedText lang={lang} text={action.label} />
                        )}
                    </button>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default LoadResponsesModal;
