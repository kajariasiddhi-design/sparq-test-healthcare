/**
 * SPARQ APPLICATION - MAIN FILE
 * 
 * WHAT THIS FILE DOES:
 * - This is the "brain" of the app that coordinates everything.
 * - It manages the main screen flow (from choosing a category to seeing the final ad pillars).
 * - It handles saving and loading data so you don't lose your work.
 * - It talks to the AI "Back-end" to generate brand descriptions and ad ideas.
 * - It controls the global settings like language and which salesperson is logged in.
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { GoogleGenAI, Type } from "@google/genai";
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import JSZip from 'jszip';
import { PROD_WEBHOOK_URL, TEST_WEBHOOK_URL, WEBHOOK_ACTIONS, GEMINI_API_KEY, REGIONS, REGION_SALESPERSONS, Region, ACCESS_LEVELS, getUserAccessLevel, AccessLevel } from './constants';
import { translations, formTranslations, industrialFormTranslations } from './data/translations';
import { section3 as lifestyleSection3 } from './data/lifestyle/section3';
import { section4 as lifestyleSection4 } from './data/lifestyle/section4';
import { section7 as lifestyleSection7 } from './data/lifestyle/section7';
import { section3 as retailSection3 } from './data/retail/section3';
import { section4 as retailSection4 } from './data/retail/section4';
import { section7 as retailSection7 } from './data/retail/section7';
import { healthcareFormTranslations } from './data/healthcareTranslations';
import { NEW_SAMPLE_PROFILES } from './data/sampleProfiles';
import { NewFormData, UploadedImage, BrandDescriptionResponse, FormSuggestions, IndustrialFormSuggestions, AdPillar, Story, Language, PastSubmission, Frame, TranscribedClip, MultilingualText, IndustrialFormData, World, LifestyleFormData, RetailFormData, HealthcareFormData } from './types';
import {
  getInitialFormData,
  transformDataForWebhook,
  mapRawDataToFormData,
  extractArrayFromWebhookResponse,
  stripHtml,
   getInitialIndustrialFormData,
   getInitialLifestyleFormData,
   getInitialRetailFormData,
   getInitialHealthcareFormData,
   transformIndustrialDataForWebhook,
  transformLifestyleDataForWebhook,
  transformRetailDataForWebhook,
  transformHealthcareDataForWebhook,
  mapRawDataToLifestyleFormData,
  mapRawDataToRetailFormData,
  mapRawDataToHealthcareFormData,
  buildFollowUpInstructions,
  cleanFollowUpSuggestions,
  FormCategory,
  inferCategory,
  mapRawDataToIndustrialFormData
} from './utils';
import { urlToUploadedImage, callGemini3 } from './utils/api';
import { exportStructuredPDF, exportStoryBriefPDF } from './utils/pdfGenerator';
import { usePillarOperations } from './hooks/usePillarOperations';
import { useWorldOperations } from './hooks/useWorldOperations';
import sparqLogo from './assets/SPARQ Logo.png';

import LanguageSelector from './components/LanguageSelector.tsx';
import Settings from './components/Settings.tsx';
import SampleDataSelector from './components/SampleDataSelector.tsx';
import LoadResponsesModal from './components/LoadResponsesModal.tsx';
import BrandForm from './components/BrandForm.tsx';
import IndustrialGoodsForm from './components/QuestionRenderer.tsx';
import LifestyleForm from './components/LifestyleForm.tsx';
import RetailForm from './components/RetailForm.tsx';
import HealthcareForm from './components/HealthcareForm.tsx';
import PositioningStatement from './components/PositioningStatement.tsx';
import AdCreative from './components/AdCreative.tsx';
import ExistingClientFlow, { RepeatFlowState, RepeatFlowAction, RepeatGoToWorlds, RepeatCategory, REPEAT_QUESTION_MAP, repeatChangesFields, repeatHighlightQuestions, repeatFlowFromRow } from './components/ExistingClientFlow.tsx';
import { existingClientTranslations } from './data/existingClientTranslations';
import { TranslatedText, Chip, RepeatChangeTickContext } from './components/FormElements.tsx';

// AI Instance removed (unused)

/**
 * Robustly parse a JSON value that may be a string, already-parsed object/array,
 * or a string with unescaped control characters from Airtable/n8n storage.
 * Returns null if all attempts fail.
 */
function robustJsonParse(raw: any): any {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') return raw; // already parsed by n8n
  const str = raw.trim();
  if (!str) return null;
  // Attempt 1: direct parse
  try { return JSON.parse(str); } catch (_) { /* fall through */ }
  // Attempt 2: fix Airtable/n8n artifact where empty string values get stored
  // as a bare comma. Pattern  :"," followed by a word char means an empty
  // string value lost its closing quote and fused with the separator comma.
  // e.g. "recommendation_reason":","user_rank" -> "recommendation_reason":"","user_rank"
  try {
    const fixed = str.replace(/:","([a-zA-Z_])/g, ':"","$1');
    return JSON.parse(fixed);
  } catch (_) { /* fall through */ }
  // Attempt 3: sanitize unescaped control characters
  try {
    const sanitized = str.replace(/[\x00-\x1f\x7f]/g, (c: string) => {
      if (c === '\n') return '\\n';
      if (c === '\r') return '\\r';
      if (c === '\t') return '\\t';
      return '';
    });
    return JSON.parse(sanitized);
  } catch (_) { /* fall through */ }
  // Attempt 4: combine both fixes
  try {
    const both = str
      .replace(/:","([a-zA-Z_])/g, ':"","$1')
      .replace(/[\x00-\x1f\x7f]/g, (c: string) => {
        if (c === '\n') return '\\n';
        if (c === '\r') return '\\r';
        if (c === '\t') return '\\t';
        return '';
      });
    return JSON.parse(both);
  } catch (_) { /* fall through */ }
  return null;
}

function App() {
  // Load initial state from localStorage or use defaults
  const loadFromStorage = <T,>(key: string, defaultValue: T): T => {
    try {
      const item = localStorage.getItem(key);
      return item ? JSON.parse(item) : defaultValue;
    } catch (error) {
      console.error(`Error loading ${key} from localStorage:`, error);
      return defaultValue;
    }
  };

  const [lang, setLang] = useState<Language>(() => loadFromStorage('sparq_lang', 'en'));
  const [webhookEnv, setWebhookEnv] = useState<'prod' | 'test'>(() => loadFromStorage('sparq_webhookEnv', 'prod'));
  const [category, setCategory] = useState<'fmcg' | 'industrial' | 'lifestyle' | 'retail' | 'healthcare' | null>(() => loadFromStorage('sparq_category', null));

  // Region and Salesperson selection (mandatory before category selection)
  const [selectedRegion, setSelectedRegion] = useState<Region | ''>(() => loadFromStorage('sparq_selectedRegion', ''));
  const [selectedSalesperson, setSelectedSalesperson] = useState<string>(() => loadFromStorage('sparq_selectedSalesperson', ''));

  const [fmcgForm, setFmcgForm] = useState<NewFormData>(() => loadFromStorage('sparq_fmcgForm', getInitialFormData()));
  const [industrialForm, setIndustrialForm] = useState<IndustrialFormData>(() => loadFromStorage('sparq_industrialForm', getInitialIndustrialFormData()));
  const [lifestyleForm, setLifestyleForm] = useState<LifestyleFormData>(() => loadFromStorage('sparq_lifestyleForm', getInitialLifestyleFormData()));
  const [retailForm, setRetailForm] = useState<RetailFormData>(() => loadFromStorage('sparq_retailForm', getInitialRetailFormData()));
  const [healthcareForm, setHealthcareForm] = useState<HealthcareFormData>(() => loadFromStorage('sparq_healthcareForm', getInitialHealthcareFormData()));

  const [fmcgPackImages, setFmcgPackImages] = useState<UploadedImage[]>(() => loadFromStorage('sparq_fmcgPackImages', []));
  const [industrialPackImages, setIndustrialPackImages] = useState<UploadedImage[]>(() => loadFromStorage('sparq_industrialPackImages', []));
  const [lifestylePackImages, setLifestylePackImages] = useState<UploadedImage[]>(() => loadFromStorage('sparq_lifestylePackImages', []));
  const [retailPackImages, setRetailPackImages] = useState<UploadedImage[]>(() => loadFromStorage('sparq_retailPackImages', []));
  const [healthcarePackImages, setHealthcarePackImages] = useState<UploadedImage[]>(() => loadFromStorage('sparq_healthcarePackImages', []));

  const [initialWorlds] = useState<World[]>(() => loadFromStorage('sparq_worlds', []));
  const [initialSelectedWorld] = useState<string | null>(() => loadFromStorage('sparq_selectedWorld', null));
  const [initialAdPillars] = useState<AdPillar[]>(() => loadFromStorage('sparq_adPillars', []));


  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [worldError, setWorldError] = useState<string | null>(null);
  const [pillarError, setPillarError] = useState<string | null>(null);
  const generateSessionId = () => `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  const [sessionId, setSessionId] = useState<string | null>(() => {
    const stored = loadFromStorage('sparq_sessionId', null);
    if (stored) return stored;
    const newId = generateSessionId();
    localStorage.setItem('sparq_sessionId', JSON.stringify(newId));
    return newId;
  });

  const [brandDescriptionResponse, setBrandDescriptionResponse] = useState<BrandDescriptionResponse | null>(() => loadFromStorage('sparq_brandDescriptionResponse', null));
  const [isEditingPositioning, setIsEditingPositioning] = useState(false);
  const [editablePositioning, setEditablePositioning] = useState(() => loadFromStorage('sparq_editablePositioning', ''));
  const [originalPositioning, setOriginalPositioning] = useState<string | null>(() => loadFromStorage('sparq_originalPositioning', null));
  const [previousPositioning, setPreviousPositioning] = useState<string | null>(null);

  const accessLevel = React.useMemo(() => getUserAccessLevel(selectedSalesperson), [selectedSalesperson]);

  const [isImageBased, setIsImageBased] = useState(() => loadFromStorage('sparq_isImageBased', false));
  const [isViewingPreviousPositioning, setIsViewingPreviousPositioning] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  const getWebhookUrl = (env: 'prod' | 'test') => {
    return env === 'prod' ? PROD_WEBHOOK_URL : TEST_WEBHOOK_URL;
  };

  const sendToWebhook = useCallback(async (action: string, data: any) => {
    const webhookUrl = getWebhookUrl(webhookEnv);
    abortControllerRef.current = new AbortController();
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          form_data: data,
          session_id: sessionId,
          "App Session ID": sessionId,
          "app_session_id": sessionId
        }),
        signal: abortControllerRef.current.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Webhook failed with status ${response.status}: ${errorText}`);
      }

      const responseText = await response.text();
      if (!responseText) {
        return {};
      }

      const responseData = JSON.parse(responseText);

      if (!sessionId && responseData.session_id) {
        setSessionId(responseData.session_id);
      }
      return responseData;

    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        console.log('Webhook request was cancelled.');
        setError('Request cancelled.');
        return null;
      }
      if (err instanceof SyntaxError) {
        console.error('Webhook returned invalid JSON:', err);
        setError('The server returned an unexpected response. Please try again.');
        throw new Error('Webhook returned invalid JSON.');
      }
      console.error('Webhook error:', err);
      setError((err as Error).message);
      throw err;
    }
  }, [webhookEnv, sessionId]);

  const getFullContext = useCallback(() => {
    if (!category) return null;
    let data: any;
    if (category === 'fmcg') {
      data = transformDataForWebhook(fmcgForm, lang, fmcgPackImages, 'fmcg', isImageBased);
    } else if (category === 'industrial') {
      data = transformIndustrialDataForWebhook(industrialForm, lang, industrialPackImages, 'industrial', isImageBased);
    } else if (category === 'lifestyle') {
      data = transformLifestyleDataForWebhook(lifestyleForm, lang, lifestylePackImages, 'lifestyle', isImageBased);
    } else if (category === 'retail') {
      data = transformRetailDataForWebhook(retailForm, lang, retailPackImages, 'retail', isImageBased);
    } else if (category === 'healthcare') {
      data = transformHealthcareDataForWebhook(healthcareForm, lang, healthcarePackImages, 'healthcare', isImageBased);
    }
    return {
      ...data,
      "Salesperson": selectedSalesperson,
      "Region": selectedRegion,
      "Session ID": sessionId,
      "App Session ID": sessionId,
      "app_session_id": sessionId,
      "image_only_mode": isImageBased ? "yes" : "no",
    };
  }, [category, lang, fmcgForm, industrialForm, lifestyleForm, retailForm, healthcareForm, fmcgPackImages, industrialPackImages, lifestylePackImages, retailPackImages, healthcarePackImages, selectedSalesperson, selectedRegion, sessionId, isImageBased]);

  const {
    worlds,
    setWorlds,
    isGeneratingWorlds,
    selectedWorld,
    setSelectedWorld,
    isGeneratingCustomWorld,
    worldImages,
    setWorldImages,
    generatingImages,
    handleGenerateWorlds,
    generateWorldImage,
    handleCreateCustomWorld,
    handleWorldEditToggle,
    handleWorldFieldChange,
    handleRecommendWorlds,
    handleClearWorldRecommendations,
    handleRankWorld,
    isAnalyzingWorlds
  } = useWorldOperations({
    getFullContext,
    brandDescriptionResponse,
    sendToWebhook,
    setError: setWorldError,
    initialWorlds,
    initialSelectedWorld
  });

  const {
    adPillars,
    setAdPillars,
    isAnalyzingPillars,
    isGeneratingPillars,
    setIsGeneratingPillars,
    handleRecommendPillars,
    handleClearRecommendations,
    handleGenerateStories,
    handleEvaluateStories,
    handleRetryEvaluationSave,
    handleFreestyleStory,
    handleUpdatePillar,
    handleTranslateStory,
    handleTranscribeAudio,
    handlePillarEditToggle,
    handlePillarFieldChange,
    handleStoryEditToggle,
    handleStoryFieldChange,
    handleSaveStory,
    handleUpdateStory,
    handleNavigateVersion,
    handleToggleViewOriginal,
    handleToggleStorySelection
  } = usePillarOperations({
    getFullContext,
    sendToWebhook,
    getWebhookUrl,
    isTestMode: webhookEnv === 'test',
    brandDescriptionResponse,
    setError: setPillarError,
    initialAdPillars,
    worlds,
    selectedWorld
  });

  const [viewingOriginalStory, setViewingOriginalStory] = useState<{ [key: string]: boolean }>({});


  const [userDismissedWorldsBlur, setUserDismissedWorldsBlur] = useState(false);
  const [isImageViewerOpen, setIsImageViewerOpen] = useState(false);
  const [imageToView, setImageToView] = useState<string | null>('');
  const [isSavingWorlds, setIsSavingWorlds] = useState(false);
  const [worldSaveSuccess, setWorldSaveSuccess] = useState(false);
  const [worldRemarks, setWorldRemarks] = useState('');
  const [worldSubmitted, setWorldSubmitted] = useState(false);
  const [isSavingPillars, setIsSavingPillars] = useState(false);
  const [pillarSaveSuccess, setPillarSaveSuccess] = useState(false);

  const [clipDuration, setClipDuration] = useState(() => loadFromStorage('sparq_clipDuration', 30));
  const audioRecorderRef = useRef<{ stopAll: () => void }>(null);
  const [transcribedClips, setTranscribedClips] = useState<TranscribedClip[]>(() => loadFromStorage('sparq_transcribedClips', []));

  const [suggestions, setSuggestions] = useState<FormSuggestions | IndustrialFormSuggestions>(() => loadFromStorage('sparq_suggestions', {}));
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const [isLoadModalOpen, setIsLoadModalOpen] = useState(false);
  const [searchResults, setSearchResults] = useState<PastSubmission[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loadedNotification, setLoadedNotification] = useState<string | null>(null);
  const [isLoadingFullSubmission, setIsLoadingFullSubmission] = useState(false);

  // Existing clients (repeat campaigns): landing choice, client picker and the repeat flow itself.
  const [clientMode, setClientMode] = useState<'new' | 'existing' | null>(null);
  const [isExistingModalOpen, setIsExistingModalOpen] = useState(false);
  const [repeatFlow, setRepeatFlow] = useState<RepeatFlowState | null>(() => loadFromStorage('sparq_repeatFlow', null));
  const [isStartingRepeat, setIsStartingRepeat] = useState(false);
  const [repeatError, setRepeatError] = useState<string | null>(null);
  // True while the open session is a repeat campaign (started here, or a repeat row loaded to continue). Every
  // brand positioning generated in it is then tagged generate_description_repeat_client, so it never shows in
  // today's Load Past Responses.
  const [isRepeatSession, setIsRepeatSession] = useState<boolean>(() => loadFromStorage('sparq_isRepeatSession', false));



  const handleCancelRequest = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsSubmitting(false);
    setIsGeneratingPillars(false);
    setAdPillars(prev => prev.map(p => ({ ...p, isGeneratingStories: false, stories: p.stories?.map(s => ({ ...s, isGeneratingSketch: false, isUpdating: false })) })));
  };

  // Save state to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem('sparq_lang', JSON.stringify(lang));
  }, [lang]);

  useEffect(() => {
    localStorage.setItem('sparq_webhookEnv', JSON.stringify(webhookEnv));
  }, [webhookEnv]);

  useEffect(() => {
    localStorage.setItem('sparq_category', JSON.stringify(category));
  }, [category]);

  useEffect(() => {
    localStorage.setItem('sparq_selectedRegion', JSON.stringify(selectedRegion));
  }, [selectedRegion]);

  useEffect(() => {
    localStorage.setItem('sparq_selectedSalesperson', JSON.stringify(selectedSalesperson));
  }, [selectedSalesperson]);

  useEffect(() => {
    if (isGeneratingWorlds) {
      setUserDismissedWorldsBlur(false);
    }
  }, [isGeneratingWorlds]);

  useEffect(() => {
    localStorage.setItem('sparq_fmcgForm', JSON.stringify(fmcgForm));
  }, [fmcgForm]);

  useEffect(() => {
    localStorage.setItem('sparq_industrialForm', JSON.stringify(industrialForm));
  }, [industrialForm]);

  useEffect(() => {
    localStorage.setItem('sparq_lifestyleForm', JSON.stringify(lifestyleForm));
  }, [lifestyleForm]);

  useEffect(() => {
    localStorage.setItem('sparq_retailForm', JSON.stringify(retailForm));
  }, [retailForm]);

  useEffect(() => {
    localStorage.setItem('sparq_healthcareForm', JSON.stringify(healthcareForm));
  }, [healthcareForm]);

  useEffect(() => {
    localStorage.setItem('sparq_fmcgPackImages', JSON.stringify(fmcgPackImages));
  }, [fmcgPackImages]);

  // Restore category if missing but we have a description (fixes UI state if category is lost)
  useEffect(() => {
    if (!category && brandDescriptionResponse) {
      if (fmcgForm.brandName || fmcgForm.productName) {
        setCategory('fmcg');
      } else if (industrialForm.brandName || industrialForm.companyName) {
        setCategory('industrial');
      } else {
        setCategory('fmcg'); // Default fallback
      }
    }
  }, [category, brandDescriptionResponse, fmcgForm, industrialForm]);

  useEffect(() => {
    localStorage.setItem('sparq_industrialPackImages', JSON.stringify(industrialPackImages));
  }, [industrialPackImages]);

  useEffect(() => {
    localStorage.setItem('sparq_lifestylePackImages', JSON.stringify(lifestylePackImages));
  }, [lifestylePackImages]);

  useEffect(() => {
    localStorage.setItem('sparq_retailPackImages', JSON.stringify(retailPackImages));
  }, [retailPackImages]);

  useEffect(() => {
    localStorage.setItem('sparq_healthcarePackImages', JSON.stringify(healthcarePackImages));
  }, [healthcarePackImages]);

  useEffect(() => {
    localStorage.setItem('sparq_sessionId', JSON.stringify(sessionId));
  }, [sessionId]);

  useEffect(() => {
    localStorage.setItem('sparq_brandDescriptionResponse', JSON.stringify(brandDescriptionResponse));
  }, [brandDescriptionResponse]);

  useEffect(() => {
    localStorage.setItem('sparq_editablePositioning', JSON.stringify(editablePositioning));
  }, [editablePositioning]);

  useEffect(() => {
    localStorage.setItem('sparq_originalPositioning', JSON.stringify(originalPositioning));
  }, [originalPositioning]);

  useEffect(() => {
    localStorage.setItem('sparq_previousPositioning', JSON.stringify(previousPositioning));
  }, [previousPositioning]);

  useEffect(() => {
    localStorage.setItem('sparq_adPillars', JSON.stringify(adPillars));
  }, [adPillars]);

  useEffect(() => {
    localStorage.setItem('sparq_isImageBased', JSON.stringify(isImageBased));
  }, [isImageBased]);

  useEffect(() => {
    localStorage.setItem('sparq_clipDuration', JSON.stringify(clipDuration));
  }, [clipDuration]);

  useEffect(() => {
    localStorage.setItem('sparq_transcribedClips', JSON.stringify(transcribedClips));
  }, [transcribedClips]);

  useEffect(() => {
    localStorage.setItem('sparq_suggestions', JSON.stringify(suggestions));
  }, [suggestions]);

  useEffect(() => {
    localStorage.setItem('sparq_worlds', JSON.stringify(worlds));
  }, [worlds]);

  useEffect(() => {
    localStorage.setItem('sparq_selectedWorld', JSON.stringify(selectedWorld));
  }, [selectedWorld]);

  useEffect(() => {
    localStorage.setItem('sparq_repeatFlow', JSON.stringify(repeatFlow));
  }, [repeatFlow]);

  useEffect(() => {
    localStorage.setItem('sparq_isRepeatSession', JSON.stringify(isRepeatSession));
  }, [isRepeatSession]);

  const resetForm = useCallback(() => {
    handleCancelRequest();

    // Preserve configuration settings
    const langToKeep = localStorage.getItem('sparq_lang');
    const envToKeep = localStorage.getItem('sparq_webhookEnv');

    // Clear local storage completely to ensure no session persistence
    localStorage.clear();

    // Restore configuration settings
    if (langToKeep) localStorage.setItem('sparq_lang', langToKeep);
    if (envToKeep) localStorage.setItem('sparq_webhookEnv', envToKeep);

    setCategory(null);
    setSelectedRegion('');
    setSelectedSalesperson('');
    setFmcgForm(getInitialFormData());
    setIndustrialForm(getInitialIndustrialFormData());
    setLifestyleForm(getInitialLifestyleFormData());
    setRetailForm(getInitialRetailFormData());
    setHealthcareForm(getInitialHealthcareFormData());
    setFmcgPackImages([]);
    setIndustrialPackImages([]);
    setLifestylePackImages([]);
    setRetailPackImages([]);
    setHealthcarePackImages([]);
    setBrandDescriptionResponse(null);
    setAdPillars([]);
    setIsEditingPositioning(false);
    setEditablePositioning('');
    setOriginalPositioning(null);
    setPreviousPositioning(null);
    setError(null);
    setSuggestions({});
    setSessionId(generateSessionId());
    setTranscribedClips([]);
    setIsImageBased(false);
    setClipDuration(30);
    setWorlds([]);
    setSelectedWorld(null);
    setWorldImages({});
    setSearchResults([]);
    setSearchError(null);
    setIsLoadModalOpen(false);
    setWorldSaveSuccess(false);
    setWorldRemarks('');
    setWorldSubmitted(false);
    setPillarSaveSuccess(false);
    setUserDismissedWorldsBlur(false);
    setClientMode(null);
    setIsExistingModalOpen(false);
    setRepeatFlow(null);
    setIsRepeatSession(false);
    setRepeatError(null);
  }, [setWorldImages, setSearchResults]);

  const updateFmcgForm = useCallback((path: string | string[], value: any) => {
    setFmcgForm(f => {
      const keys = Array.isArray(path) ? path : path.split(".");
      const oldVal = keys.reduce((acc, key) => acc?.[key], f as any);
      const finalValue = typeof value === 'function' ? value(oldVal) : value;
      const copy = structuredClone(f);
      let cur: any = copy;
      for (let i = 0; i < keys.length - 1; i++) {
        if (cur[keys[i]] === undefined || cur[keys[i]] === null) {
          cur[keys[i]] = {}; // Create nested objects if they don't exist
        }
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = finalValue;
      return copy;
    });
  }, []);

  const updateIndustrialForm = useCallback((path: string | string[], value: any) => {
    setIndustrialForm(f => {
      const keys = Array.isArray(path) ? path : path.split(".");
      const oldVal = keys.reduce((acc, key) => acc?.[key], f as any);
      const finalValue = typeof value === 'function' ? value(oldVal) : value;
      const copy = structuredClone(f);
      let cur: any = copy;
      for (let i = 0; i < keys.length - 1; i++) {
        if (cur[keys[i]] === undefined || cur[keys[i]] === null) {
          cur[keys[i]] = {};
        }
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = finalValue;
      return copy;
    });
  }, []);

  const updateLifestyleForm = useCallback((path: string | string[], value: any) => {
    setLifestyleForm((f: any) => {
      const keys = Array.isArray(path) ? path : path.split(".");
      const oldVal = keys.reduce((acc: any, key: any) => acc?.[key], f as any);
      const finalValue = typeof value === 'function' ? value(oldVal) : value;
      const copy = structuredClone(f);
      let cur: any = copy;
      for (let i = 0; i < keys.length - 1; i++) {
        if (cur[keys[i]] === undefined || cur[keys[i]] === null) {
          cur[keys[i]] = {};
        }
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = finalValue;
      return copy;
    });
  }, []);

  const updateRetailForm = useCallback((path: string | string[], value: any) => {
    setRetailForm((f: any) => {
      const keys = Array.isArray(path) ? path : path.split(".");
      const oldVal = keys.reduce((acc: any, key: any) => acc?.[key], f as any);
      const finalValue = typeof value === 'function' ? value(oldVal) : value;
      const copy = structuredClone(f);
      let cur: any = copy;
      for (let i = 0; i < keys.length - 1; i++) {
        if (cur[keys[i]] === undefined || cur[keys[i]] === null) {
          cur[keys[i]] = {};
        }
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = finalValue;
      return copy;
    });
  }, []);

  const updateHealthcareForm = useCallback((path: string | string[], value: any) => {
    setHealthcareForm((f: any) => {
      const keys = Array.isArray(path) ? path : path.split(".");
      const oldVal = keys.reduce((acc: any, key: any) => acc?.[key], f as any);
      const finalValue = typeof value === 'function' ? value(oldVal) : value;
      const copy = structuredClone(f);
      let cur: any = copy;
      for (let i = 0; i < keys.length - 1; i++) {
        if (cur[keys[i]] === undefined || cur[keys[i]] === null) {
          cur[keys[i]] = {};
        }
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = finalValue;
      return copy;
    });
  }, []);

  const handleSampleSelect = useCallback((data: any, name: MultilingualText, cat: 'fmcg' | 'industrial' | 'lifestyle' | 'retail' | 'healthcare') => {
    // Deep clone to avoid mutating original data
    const processedData = JSON.parse(JSON.stringify(data));
    
    // Recursive function to flatten all translatable fields
    const flattenTranslations = (obj: any) => {
      if (!obj || typeof obj !== 'object') return;
      
      Object.keys(obj).forEach(key => {
        const val = obj[key];
        if (val && typeof val === 'object') {
          if ('en' in val && ('hi' in val || 'ta' in val)) {
            // It's a translation object, flatten it
            obj[key] = val.en;
          } else {
            // It's a regular object, recurse
            flattenTranslations(val);
          }
        }
      });
    };

    flattenTranslations(processedData);

    if (cat === 'fmcg') {
      setFmcgForm(processedData);
    } else if (cat === 'industrial') {
      setIndustrialForm(processedData);
    } else if (cat === 'lifestyle') {
      setLifestyleForm(processedData);
    } else if (cat === 'retail') {
      setRetailForm(processedData);
    } else if (cat === 'healthcare') {
      setHealthcareForm(processedData);
    }
    setLoadedNotification(`${translations.loadResponsesModal.loadedNotification[lang]} ${name[lang] || name.en}`);
    setTimeout(() => setLoadedNotification(null), 3000);
  }, [lang]);



  // Load Past Responses uses search_discussions. The Existing client picker uses search_clients: it lists the same
  // rows plus every repeat campaign (Action "generate_description_repeat_client"), so a 3rd campaign can start
  // from the 2nd. With repeat_only (accounts that generate the scripts) it lists repeat campaigns only.
  const searchWithAction = useCallback(async (action: string, date: string, salesperson: string, category: string, extra: Record<string, unknown> = {}) => {
    setIsSearching(true);
    setSearchError(null);
    setSearchResults([]);
    try {
      const responseData = await sendToWebhook(action, { date, salesperson, category, ...extra });
      console.log('Search discussions response:', responseData);
      const results = extractArrayFromWebhookResponse(responseData) as any[] || [];
      console.log('Extracted results:', results);
      const mappedResults: PastSubmission[] = results.map((r, idx) => ({
        executionId: r.executionID || r.executionId || r.id || r.execution_id || `temp_${idx}_${Date.now()}`,
        sessionId: r.sessionID || r.sessionId || r.session_id || null,
        brandName: r.brandName || r.brand || r['Brand Name'] || r.BrandName || r.brand_name || r['Ad Brand'] || r.adBrand || r.productName || r.product_name || r['Product to Showcase'] || `Submission ${idx + 1}`,
        snippet: r.snippet || r.description || r.overview || '',
        timestamp: r.timestamp || r.Timestamp || r.Date || r.date || r.created_at || new Date().toISOString(),
        salesperson: r.salesperson || r.Salesperson || r.SalesPerson || r.sales_person || '',
        region: r.region || r.Region || r.state || r.State || '',
        category: category as PastSubmission['category'],
        isRepeat: (r.action || r.Action) === WEBHOOK_ACTIONS.GENERATE_REPEAT_DESCRIPTION,
      }));
      console.log('Mapped results:', mappedResults);
      setSearchResults(mappedResults);
    } catch (err) {
      setSearchError((err as Error).message);
    } finally {
      setIsSearching(false);
    }
  }, [sendToWebhook]);

  // The accounts that pick up a repeat campaign after the salesperson (pillar or story access). Their Existing
  // client list opens on the Repeat filter, and a repeat row there continues that campaign.
  const isScriptAccount = accessLevel !== ACCESS_LEVELS.WORLD_ONLY;

  // Both Load Past Responses and the Existing client list search through search_clients: the same rows as
  // search_discussions plus every repeat campaign, tagged. Load Past Responses (under New client) keeps the new
  // rows only; the Existing client list has All / Repeat / New. The filter and the search box work in the app.
  const searchClients = useCallback((date: string, salesperson: string, category: string) =>
    searchWithAction(WEBHOOK_ACTIONS.SEARCH_CLIENTS, date, salesperson, category),
    [searchWithAction]);

  /**
   * Loads a past response. With asRepeat, it opens it as an existing client starting a repeat campaign:
   * the old answers, positioning and worlds come back, but under a NEW session (the old campaign's rows are
   * never written to), with the worlds unranked and nothing selected.
   */
  const loadFullSubmission = useCallback(async (submission: PastSubmission, options?: { asRepeat?: boolean }) => {
    const asRepeat = !!options?.asRepeat;
    setIsLoadingFullSubmission(true);
    setSearchError(null);
    try {
      const response = await sendToWebhook(WEBHOOK_ACTIONS.LOAD_DISCUSSION, {
        execution_id: submission.executionId,
        category: submission.category
      });
      // The discussion data might be nested in response.response.body or just response
      const fullData = response?.response?.body || response?.body || response;
      const data = Array.isArray(fullData) ? fullData[0] : fullData;

      if (data) {
        const detectedCategory = submission.category || inferCategory(data);
        if (data.language) setLang(data.language as Language);

        if (detectedCategory === 'industrial') {
          const formData = mapRawDataToIndustrialFormData(data);
          setIndustrialForm(formData);
          setCategory('industrial');
          setIndustrialPackImages([]);
          if (data.packImages) {
            const loadedImages = await Promise.all(data.packImages.map(urlToUploadedImage));
            setIndustrialPackImages(loadedImages.filter((img): img is UploadedImage => !!img));
          }
        } else if (detectedCategory === 'lifestyle') {
          const formData = mapRawDataToLifestyleFormData(data);
          setLifestyleForm(formData);
          setCategory('lifestyle');
          setLifestylePackImages([]);
          if (data.packImages) {
            const loadedImages = await Promise.all(data.packImages.map(urlToUploadedImage));
            setLifestylePackImages(loadedImages.filter((img): img is UploadedImage => !!img));
          }
        } else if (detectedCategory === 'retail') {
          const formData = mapRawDataToRetailFormData(data);
          setRetailForm(formData);
          setCategory('retail');
          setRetailPackImages([]);
          if (data.packImages) {
            const loadedImages = await Promise.all(data.packImages.map(urlToUploadedImage));
            setRetailPackImages(loadedImages.filter((img): img is UploadedImage => !!img));
          }
        } else if (detectedCategory === 'healthcare') {
          const formData = mapRawDataToHealthcareFormData(data);
          setHealthcareForm(formData);
          setCategory('healthcare');
          setHealthcarePackImages([]);
          if (data.packImages) {
            const loadedImages = await Promise.all(data.packImages.map(urlToUploadedImage));
            setHealthcarePackImages(loadedImages.filter((img): img is UploadedImage => !!img));
          }
        } else {
          const formData = mapRawDataToFormData(data);
          setFmcgForm(formData);
          setCategory('fmcg');
          setFmcgPackImages([]);
          if (data.packImages) {
            const loadedImages = await Promise.all(data.packImages.map(urlToUploadedImage));
            setFmcgPackImages(loadedImages.filter((img): img is UploadedImage => !!img));
          }
        }

        // Clear existing state before loading new data to handle partial responses robustly
        setWorlds([]);
        setAdPillars([]);
        setWorldImages({});
        setSearchResults([]);
        setSearchError(null);

        // 1. Restore Positioning / Brand Description
        let positioning = data["Updated Positioning"] || data["Positioning"] || data["positioning"] || data["Brand Description"] || data["positioningStatement"] || data.brandDescriptionResponse?.positioning;

        let worldPrefsRaw = data["World Preferences"] || data["World Rankings"] || data["world_rankings"] || data["Selected Worlds"] || data["all_worlds"];
        let basicWorldsRaw = data["Worlds"] || data["worlds"] || data["Worlds Snapshot"];
        let pillarPrefsRaw = data["Pillar Preferences"] || data["Pillar Rankings"] || data["pillar_rankings"] || data["all_pillars"];
        let basicPillarsRaw = data["Ad Pillers"] || data["pillars"] || data["Ad Pillars Snapshot"];
        
        // If positioning is missing but other results exist, we should still show the results section
        const hasResults = !!(positioning || worldPrefsRaw || basicWorldsRaw || pillarPrefsRaw || basicPillarsRaw);
        
        if (hasResults && !positioning) {
          positioning = "[Restored from previous session]";
        }

        if (positioning) {
          const originalText = typeof positioning === 'string'
            ? positioning
            : (positioning?.[`${lang}_positioning`] || positioning?.english_positioning || '');
          setBrandDescriptionResponse({ positioning });
          setEditablePositioning(originalText);
          setOriginalPositioning(originalText);
        }

        // 2. Restore Worlds from Preferences (ranked/recommended) or basic Worlds
        
        

        if (worldPrefsRaw) {
          const worldPrefs = robustJsonParse(worldPrefsRaw);
          if (Array.isArray(worldPrefs)) {
            setWorlds(worldPrefs.map((wp: any) => ({
              id: wp.id,
              title: wp.title || wp.label || 'Untitled World',
              description: wp.description || wp.snapshot || '',
              isCustom: !!wp.is_custom,
              recommended: wp.is_recommended === 'yes' || !!wp.recommended,
              recommendationReason: wp.recommendation_reason || wp.reason || wp.recommendationReason,
              ranking: wp.user_rank || wp.ranking
            })));
          } else {
            console.error("Failed to parse World Preferences — raw value:", worldPrefsRaw);
          }
        } else if (basicWorldsRaw) {
          const basicWorlds = robustJsonParse(basicWorldsRaw);
          if (Array.isArray(basicWorlds)) {
            setWorlds(basicWorlds.map((w: any) => ({
              id: w.id,
              title: w.label || w.title || 'Untitled World',
              description: w.snapshot || w.description || '',
            })));
          } else {
            console.error("Failed to parse Worlds — raw value:", basicWorldsRaw);
          }
        }

        basicPillarsRaw = data["Ad Pillars"] || data.adPillars || data["Pillars"];

        if (pillarPrefsRaw) {
          const pillarPrefs = robustJsonParse(pillarPrefsRaw);
          if (Array.isArray(pillarPrefs)) {
            setAdPillars(pillarPrefs.map((pp: any) => ({
              pillar_id: pp.id || pp.pillar_id,
              pillar_name: pp.name || pp.pillar_name,
              name: pp.name || pp.pillar_name,
              life_problem: pp.lifestyle_problem || pp.life_problem,
              lifestyle_problem: pp.lifestyle_problem || pp.life_problem,
              hook_world_snapshot: pp.hook_world_snapshot,
              recommended: pp.is_recommended === 'yes' || !!pp.recommended,
              recommendationReason: pp.recommendation_reason || pp.reason || pp.recommendationReason,
              isSelected: pp.is_selected === 'yes' || !!pp.isSelected
            })));
          } else {
            console.error("Failed to parse Pillar Preferences — raw value:", pillarPrefsRaw);
          }
        } else if (basicPillarsRaw) {
          const raw = robustJsonParse(basicPillarsRaw);
          if (Array.isArray(raw)) setAdPillars(raw);
          else console.error("Failed to parse Ad Pillars — raw value:", basicPillarsRaw);
        }

        // 4. Restore Metadata
        // 4. Metadata handling 
        // We purposefully DON'T overwrite selectedSalesperson or selectedRegion here.
        // This ensures the person who is currently browsing (the "Session User") 
        // keeps their own identity and associated access level (FULL, PILLAR, or WORLD).
        // If they save changes, the record will then be correctly attributed to them.

        // 5. Restore World Remarks
        const remarksRaw = data["World Remarks"] || data["optional_remarks"] || '';
        setWorldRemarks(remarksRaw);

        // 6. If loaded worlds already have rankings, suppress the "Rank worlds" callout
        if (worldPrefsRaw) {
          try {
            const worldPrefs = typeof worldPrefsRaw === 'string' ? JSON.parse(worldPrefsRaw) : worldPrefsRaw;
            if (Array.isArray(worldPrefs) && worldPrefs.some((wp: any) => (wp.user_rank || wp.ranking || 0) > 0)) {
              setWorldSubmitted(true);
            }
          } catch (e) { /* ignore parse errors, badge will show as fallback */ }
        }

        const loadedSessionId = data["app_session_id"] || data["App Session ID"] || data.session_id || data.sessionId;
        if (asRepeat) {
          // A repeat campaign never writes to the old campaign's rows: it gets its own session.
          setSessionId(generateSessionId());
          setIsRepeatSession(true);
          const oldText = typeof positioning === 'string'
            ? positioning
            : (positioning?.[`${lang}_positioning`] || positioning?.english_positioning || '');
          setRepeatFlow({
            brandName: submission.brandName,
            lastSessionDate: submission.timestamp,
            lastSalesperson: submission.salesperson || '',
            previousSessionId: loadedSessionId || null,
            previousExecutionId: submission.executionId,
            previousPositioning: oldText === "[Restored from previous session]" ? '' : oldText,
            step: 'positioning',
            same: false,
            audience: false,
            promise: false,
            others: false,
            objectivesChanged: null,
          });
          // The old worlds come back unranked, with nothing selected; pillars and stories are not carried over.
          setWorlds(prev => prev.map(w => ({ ...w, ranking: undefined })));
          setSelectedWorld(null);
          setWorldSubmitted(false);
          setWorldRemarks('');
          setWorldImages({});
          setAdPillars([]);
          setRepeatError(null);
          setIsExistingModalOpen(false);
        } else {
          // Continuing a session as it is. A repeat campaign row keeps its repeat tag on any new positioning, and
          // shows what the salesperson answered (checklist, objectives, changed questions highlighted in the form).
          const rowText = typeof positioning === 'string'
            ? positioning
            : (positioning?.[`${lang}_positioning`] || positioning?.english_positioning || '');
          setRepeatFlow(submission.isRepeat
            ? repeatFlowFromRow(data, {
                brandName: submission.brandName,
                date: submission.timestamp,
                salesperson: submission.salesperson || '',
                executionId: submission.executionId,
                positioning: rowText === "[Restored from previous session]" ? '' : rowText,
              })
            : null);
          setIsRepeatSession(!!submission.isRepeat);
          setSessionId(loadedSessionId);
          setIsExistingModalOpen(false);
        }
        setLoadedNotification(`${translations.loadResponsesModal.loadedNotification[lang]} "${submission.brandName}"`);
        setTimeout(() => setLoadedNotification(null), 3000);
        setIsLoadModalOpen(false);
      } else {
        throw new Error("No data returned for this submission.");
      }
    } catch (err) {
      setSearchError((err as Error).message);
    } finally {
      setIsLoadingFullSubmission(false);
    }
  }, [sendToWebhook, lang, setWorlds, setAdPillars, setLang, setSessionId, setFmcgForm, setIndustrialForm, setCategory, setBrandDescriptionResponse, setEditablePositioning, setOriginalPositioning, setFmcgPackImages, setIndustrialPackImages, setLifestyleForm, setRetailForm, setLifestylePackImages, setRetailPackImages, setWorldRemarks, setWorldSubmitted, setSelectedWorld, setWorldImages]);

  /** Generates the brand positioning. Resolves true when a positioning came back. */
  const handleWebhookSubmit = useCallback(async (event?: React.FormEvent): Promise<boolean> => {
    event?.preventDefault();
    // Stage 1 of a repeat campaign: the old worlds stay, to be shown at stage 3.
    const keepRepeatWorlds = !!repeatFlow && repeatFlow.step !== 'done';
    setIsSubmitting(true);
    setError(null);
    setBrandDescriptionResponse(null);
    setAdPillars([]);

    // Download Recordings as ZIP
    if (transcribedClips.length > 0) {
      try {
        const zip = new JSZip();
        transcribedClips.forEach((clip) => {
          // Ensure unique names
          const fileName = `${clip.name.replace(/[^a-z0-9]/gi, '_')}.webm`;
          zip.file(fileName, clip.blob);
        });
        const content = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(content);
        const a = document.createElement('a');
        a.href = url;
        const activeFormZip = category === 'fmcg' ? fmcgForm : industrialForm;
        const brandNameZip = (activeFormZip as any).brandName || (activeFormZip as any).adBrand || (activeFormZip as any).brands || 'Brand';
        const safeBrandName = brandNameZip.replace(/[^a-z0-9]/gi, '-');
        a.download = `SPARQ-Recordings-${safeBrandName}-${new Date().toISOString().split('T')[0]}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch (zipErr) {
        console.error("Failed to zip recordings:", zipErr);
        // Continue with submission even if zip fails
      }
    }


    // Salesperson is now selected at the App level, not in the form
    if (!selectedSalesperson) {
      alert(translations.pleaseSelectSalesperson[lang]);
      setIsSubmitting(false);
      return false;
    }

    // Question 1.2 is mandatory unless in image-only mode
    if (!isImageBased) {
      const isMissing1_2 = 
        category === 'fmcg' ? !fmcgForm.brandName :
        category === 'industrial' ? !industrialForm.adBrand :
        category === 'lifestyle' ? !lifestyleForm.brands :
        category === 'retail' ? !retailForm.storeName :
        category === 'healthcare' ? !healthcareForm.hospitalName :
        false;

      if (isMissing1_2) {
        alert(translations.pleaseFillQuestion1_2[lang]);
        const element = document.getElementById('q1_2_input');
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          element.focus();
        }
        setIsSubmitting(false);
        return false;
      }
    }

    const webhookData = getFullContext();
    if (!webhookData) {
      setIsSubmitting(false);
      return false;
    }

    try {
      // In a repeat campaign the positioning agent runs under the repeat tag (keep_positioning "no"), and the
      // row records what changed (when this campaign was started here, not continued).
      const responseData = isRepeatSession
        ? await sendToWebhook(WEBHOOK_ACTIONS.GENERATE_REPEAT_DESCRIPTION, {
            ...webhookData,
            keep_positioning: 'no',
            // A pillar/story account regenerating an opened repeat campaign (review) sends none of them.
            ...(repeatFlow && !repeatFlow.review ? repeatChangesFields(repeatFlow) : {}),
          })
        : await sendToWebhook(WEBHOOK_ACTIONS.GENERATE_DESCRIPTION, webhookData);
      if (responseData) {
        setBrandDescriptionResponse(responseData);
        const originalText = typeof responseData.positioning === 'string'
          ? responseData.positioning
          : (responseData.positioning?.[`${lang}_positioning`] || responseData.positioning?.english_positioning || '');
        setEditablePositioning(originalText);
        setOriginalPositioning(originalText);
        
        // CLEAR PREVIOUS STAGES TO PREVENT DATA MIXING
        if (!keepRepeatWorlds) {
          setWorlds([]);
          setWorldImages({});
        }
        setAdPillars([]);
        setSearchResults([]);
        return true;
      }
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, [category, fmcgForm, industrialForm, lifestyleForm, retailForm, healthcareForm, fmcgPackImages, industrialPackImages, lang, sendToWebhook, transcribedClips, selectedSalesperson, selectedRegion, isImageBased, getFullContext, isRepeatSession, repeatFlow]);

  // ── Existing clients: repeat campaign ──

  /**
   * The block of each question (displayed numbers, e.g. "3.1") in the form: the label's parent, unless that parent
   * is the whole section or also holds other questions. Then it's the label plus what follows it, up to the next
   * question.
   */
  const findQuestionBlocks = useCallback((root: HTMLElement, questions: string[]): HTMLElement[] => questions
    .flatMap(q => Array.from(root.querySelectorAll<HTMLElement>(`[data-q="${q}"]`)))
    .flatMap(label => {
      const parent = label.parentElement;
      const isSection = !parent || ['FIELDSET', 'SECTION', 'FORM'].includes(parent.tagName);
      if (!isSection && parent!.querySelectorAll('[data-q]').length === 1) return [parent as HTMLElement];
      const own: HTMLElement[] = [label];
      let next = label.nextElementSibling as HTMLElement | null;
      while (next && !next.matches('[data-q]') && !next.querySelector('[data-q]')) {
        own.push(next);
        next = next.nextElementSibling as HTMLElement | null;
      }
      return own;
    }), []);

  /** Highlights these questions in the form; with scroll, brings the first one (or the form's top) into view. */
  const highlightRepeatQuestions = useCallback((questions: string[], scroll: boolean) => {
    const root = document.getElementById('repeat-form');
    if (!root) return;
    root.querySelectorAll('.repeat-q-highlight').forEach(el => el.classList.remove('repeat-q-highlight'));
    const blocks = findQuestionBlocks(root, questions);
    blocks.forEach(el => el.classList.add('repeat-q-highlight'));
    if (scroll) (blocks[0] || root).scrollIntoView({ behavior: 'smooth', block: blocks[0] ? 'center' : 'start' });
  }, [findQuestionBlocks]);

  const repeatStep = repeatFlow?.step;
  // Opened again (review): what the salesperson marked, plus the ad objective questions when they said Yes.
  const isRepeatReview = !!repeatFlow?.review;
  const repeatHighlights = repeatFlow && (repeatStep === 'editing' || isRepeatReview)
    ? [
        ...repeatHighlightQuestions(repeatFlow, category as RepeatCategory),
        ...(isRepeatReview && repeatFlow.objectivesChanged ? REPEAT_QUESTION_MAP[category as RepeatCategory]?.objectives || [] : []),
      ].join('|')
    : '';

  // Stage 1 with a change, or a repeat campaign opened again: keep the highlights in step with the ticks (the
  // form re-renders as it's edited).
  useEffect(() => {
    if (repeatStep !== 'editing' && !isRepeatReview) {
      document.querySelectorAll('#repeat-form .repeat-q-highlight').forEach(el => el.classList.remove('repeat-q-highlight'));
      return;
    }
    const t = setTimeout(() => highlightRepeatQuestions(repeatHighlights ? repeatHighlights.split('|') : [], false), isRepeatReview ? 400 : 50);
    return () => clearTimeout(t);
  }, [repeatStep, isRepeatReview, repeatHighlights, highlightRepeatQuestions]);

  // Stage 2: the form shows only the ad objective questions (#repeat-form gets repeat-objectives-only through its
  // className). Every element on the way from the form to those questions is marked rq-path, the questions' own
  // blocks rq-block; CSS hides everything else. The observer re-marks when questions appear (e.g. 6.5B after
  // 6.5A) or React rewrites a className. Marking only touches classes that are wrong, so it doesn't feed itself.
  // Once "Change in ad objectives?" is answered, the form's last section (salesperson details, customer ID, pack
  // images) shows under the questions too, marked rq-final; its pack images are marked rq-images (hidden by CSS when
  // the brand remains the same, since no description is generated). Before "Yes" the objective questions alone are
  // inert, so the last section stays editable.
  const repeatObjectivesAnswered = repeatFlow?.objectivesChanged !== null && repeatFlow?.objectivesChanged !== undefined;
  const repeatObjectivesLocked = repeatFlow?.objectivesChanged !== true;
  useEffect(() => {
    const root = document.getElementById('repeat-form');
    const clear = () => {
      root?.querySelectorAll('.rq-path, .rq-block, .rq-final, .rq-images').forEach(el => el.classList.remove('rq-path', 'rq-block', 'rq-final', 'rq-images'));
      root?.querySelectorAll('[data-rq-inert]').forEach(el => { el.removeAttribute('inert'); el.removeAttribute('data-rq-inert'); });
    };
    if (!root || (repeatStep !== 'objectives' && repeatStep !== 'description')) { clear(); return; }
    const questions = REPEAT_QUESTION_MAP[category as RepeatCategory]?.objectives || [];
    const mark = () => {
      const questionBlocks = findQuestionBlocks(root, questions);
      const sections = root.querySelectorAll<HTMLElement>('form section');
      const final = repeatObjectivesAnswered ? sections[sections.length - 1] || null : null;
      const blocks = new Set<HTMLElement>(final ? [...questionBlocks, final] : questionBlocks);
      root.querySelectorAll<HTMLElement>('.rq-final').forEach(el => { if (el !== final) el.classList.remove('rq-final'); });
      if (final && !final.classList.contains('rq-final')) final.classList.add('rq-final');
      // The pack images: the uploader, or its wrapper when that holds only a heading and the uploader.
      const uploader = final?.querySelector<HTMLElement>('[data-image-uploader]') || null;
      const images = uploader && uploader.parentElement && uploader.parentElement.children.length <= 2 ? uploader.parentElement : uploader;
      root.querySelectorAll<HTMLElement>('.rq-images').forEach(el => { if (el !== images) el.classList.remove('rq-images'); });
      if (images && !images.classList.contains('rq-images')) images.classList.add('rq-images');
      root.querySelectorAll<HTMLElement>('[data-rq-inert]').forEach(el => {
        if (!repeatObjectivesLocked || !questionBlocks.includes(el)) { el.removeAttribute('inert'); el.removeAttribute('data-rq-inert'); }
      });
      if (repeatObjectivesLocked) questionBlocks.forEach(el => { if (!el.hasAttribute('data-rq-inert')) { el.setAttribute('inert', ''); el.setAttribute('data-rq-inert', ''); } });
      const path = new Set<HTMLElement>();
      blocks.forEach(block => {
        let up = block.parentElement;
        while (up && up !== root) { path.add(up); up = up.parentElement; }
      });
      root.querySelectorAll<HTMLElement>('.rq-path').forEach(el => { if (!path.has(el)) el.classList.remove('rq-path'); });
      root.querySelectorAll<HTMLElement>('.rq-block').forEach(el => { if (!blocks.has(el)) el.classList.remove('rq-block'); });
      path.forEach(el => { if (!el.classList.contains('rq-path')) el.classList.add('rq-path'); });
      blocks.forEach(el => { if (!el.classList.contains('rq-block')) el.classList.add('rq-block'); });
    };
    mark();
    const observer = new MutationObserver(() => mark());
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    return () => { observer.disconnect(); clear(); };
  }, [repeatStep, category, findQuestionBlocks, repeatObjectivesAnswered, repeatObjectivesLocked]);

  const scrollToRepeatObjectives = () =>
    setTimeout(() => document.getElementById('repeat-objectives')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);

  /** Stage 1 "Continue": "remains the same" goes straight to the ad objectives; a change opens the full form. */
  const handleRepeatConfirmPositioning = useCallback(() => {
    if (!repeatFlow) return;
    setRepeatError(null);
    if (repeatFlow.same) {
      setRepeatFlow({ ...repeatFlow, step: 'objectives' });
      scrollToRepeatObjectives();
      return;
    }
    const next: RepeatFlowState = { ...repeatFlow, step: 'editing' };
    setRepeatFlow(next);
    setTimeout(() => highlightRepeatQuestions(repeatHighlightQuestions(next, category as RepeatCategory), true), 150);
  }, [repeatFlow, category, highlightRepeatQuestions]);

  /** Stage 1, a change: the changes are made in the form → the ad objectives. */
  const handleRepeatToObjectives = useCallback(() => {
    setRepeatFlow(f => (f ? { ...f, step: 'objectives' } : f));
    scrollToRepeatObjectives();
  }, []);

  // After the two questions: the world recommendation runs once the positioning (kept or new) is in place, on a
  // fresh render so it reads the new positioning.
  // Holds where to scroll once the worlds show: the description (kept brand, seen for the first time) or the worlds
  // (changed brand, the description was already shown under the form).
  const [repeatRecommendPending, setRepeatRecommendPending] = useState<false | 'positioning-section' | 'worlds-section'>(false);
  useEffect(() => {
    if (!repeatRecommendPending || repeatStep !== 'done' || !brandDescriptionResponse) return;
    const target = repeatRecommendPending;
    setRepeatRecommendPending(false);
    if (worlds.length > 0) handleRecommendWorlds();
    setTimeout(() => (document.getElementById(target) || document.getElementById('positioning-section'))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
  }, [repeatRecommendPending, repeatStep, brandDescriptionResponse, worlds.length, handleRecommendWorlds]);

  /** "Go to Worlds Stage": the brand description and the old worlds show. */
  const finishRepeatQuestions = useCallback((scrollTo: 'positioning-section' | 'worlds-section' = 'positioning-section') => {
    setRepeatFlow(f => (f ? { ...f, step: 'done', oldWorldsPending: worlds.length > 0 } : f));
    setRepeatRecommendPending(scrollTo);
  }, [worlds.length]);

  /**
   * End of stage 2, positioning remains the same: stands in for generate_description in the new session.
   * 1. generate_description_repeat_client with keep_positioning "yes" records the form (with the final ad
   *    objectives and what changed) as a row of the new session. No agent runs.
   * 2. save_edits_positioning carries the old positioning over (it lands in "Updated Positioning").
   */
  const handleRepeatKeepPositioning = useCallback(async () => {
    const context = getFullContext();
    if (!context || !repeatFlow) return;
    setIsStartingRepeat(true);
    setRepeatError(null);
    try {
      const recorded = await sendToWebhook(WEBHOOK_ACTIONS.GENERATE_REPEAT_DESCRIPTION, {
        ...context,
        keep_positioning: 'yes',
        ...repeatChangesFields(repeatFlow),
        brandDescriptionResponse,
      });
      if (recorded === null) return; // cancelled
      const positioningForSave = editablePositioning || repeatFlow.previousPositioning || '';
      await sendToWebhook(WEBHOOK_ACTIONS.SAVE_EDITS_POSITIONING, {
        ...context,
        original: originalPositioning || positioningForSave,
        edited: positioningForSave,
      });
      finishRepeatQuestions();
    } catch (err) {
      setRepeatError(`${existingClientTranslations.startFailed[lang]} (${(err as Error).message})`);
    } finally {
      setIsStartingRepeat(false);
    }
  }, [getFullContext, sendToWebhook, brandDescriptionResponse, editablePositioning, originalPositioning, repeatFlow, finishRepeatQuestions, lang]);

  /**
   * End of stage 2, brand changed ("Generate Description"): the positioning agent runs under the repeat tag, with
   * the form as edited in both stages (pack images included) and what changed. The new description shows under the
   * form with "Go to Worlds Stage" under it; the old worlds are kept for then.
   */
  const handleRepeatGeneratePositioning = useCallback(async () => {
    setRepeatError(null);
    const ok = await handleWebhookSubmit();
    if (!ok) return;
    setRepeatFlow(f => (f ? { ...f, step: 'description' } : f));
    setTimeout(() => document.getElementById('positioning-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
  }, [handleWebhookSubmit]);

  /**
   * The old worlds go into the new session's Worlds column with Save Rankings, not straight after the
   * positioning: with a new positioning, n8n replies before it writes the session's row, so a session-wide save
   * sent right away could create a stray row. Custom worlds added by then go in too.
   */
  const saveRepeatOldWorlds = useCallback(async (context: Record<string, any>) => {
    if (!repeatFlow?.oldWorldsPending || worlds.length === 0) return;
    await sendToWebhook(WEBHOOK_ACTIONS.SAVE_REPEAT_WORLDS, {
      ...context,
      // Same shape the World Agent writes to the Worlds column.
      worlds: worlds.map(w => ({ id: w.id, label: w.title, snapshot: w.description, ...(w.isCustom ? { is_custom: true } : {}) })),
    });
    setRepeatFlow(f => (f ? { ...f, oldWorldsPending: false } : f));
  }, [repeatFlow, worlds, sendToWebhook]);

  /** Regenerating replaces the old worlds (generate_worlds writes the new ones), so they're no longer saved. */
  const handleGenerateWorldsInFlow = useCallback(() => {
    setRepeatFlow(f => (f?.oldWorldsPending ? { ...f, oldWorldsPending: false } : f));
    return handleGenerateWorlds();
  }, [handleGenerateWorlds]);

  // While the repeat flow runs, the form's own Generate button is hidden and the flow's button under the form
  // ends each stage. Enter in a form field still submits the form, so it does nothing then.
  const isRepeatPending = !!repeatFlow && repeatFlow.step !== 'done';
  const handleFormSubmit = useCallback((event?: React.FormEvent) => {
    if (!isRepeatPending) return handleWebhookSubmit(event);
    event?.preventDefault();
  }, [isRepeatPending, handleWebhookSubmit]);

  /**
   * Stage 1 with "Others": the "Changed" ticks shown next to every question of the form. Opened again (review):
   * the same ticks, as the salesperson left them, read-only.
   */
  const repeatTickContext = useMemo(() => {
    if (!repeatFlow || !repeatFlow.others || (repeatFlow.step !== 'editing' && !repeatFlow.review)) return null;
    const ticked = repeatFlow.changedQuestions || [];
    if (repeatFlow.review) {
      return { isTicked: (q: string) => ticked.includes(q), toggle: () => {}, label: existingClientTranslations.changedTick, readOnly: true };
    }
    return {
      isTicked: (q: string) => ticked.includes(q),
      toggle: (q: string) => setRepeatFlow(f => {
        if (!f) return f;
        const list = f.changedQuestions || [];
        return { ...f, changedQuestions: list.includes(q) ? list.filter(x => x !== q) : [...list, q] };
      }),
      label: existingClientTranslations.changedTick,
    };
  }, [repeatFlow]);

  /**
   * In a repeat campaign the full form shows only at stage 1 after a change; stage 2 shows its objective
   * questions. Opened again (review), the full form shows, filled and editable.
   */
  // Stage 1 before answering: "View the form filled last time" unfolds the form below the card, read-only.
  const isViewingOldForm = !!repeatFlow && repeatFlow.step === 'positioning' && !!repeatFlow.showOldForm && !repeatFlow.review;
  // Stage 2 (and the generated description under it): only the objective questions + the last section show.
  const isRepeatStage2 = !!repeatFlow && (repeatFlow.step === 'objectives' || repeatFlow.step === 'description');
  const isRepeatFormVisible = !repeatFlow || repeatFlow.step === 'editing' || isRepeatStage2 || !!repeatFlow.review || isViewingOldForm;
  // The whole form is locked only for "View the form filled last time". At stage 2 before "Yes", only the objective
  // questions are (inert, set by the stage 2 marking), so the salesperson details stay editable.
  const isRepeatFormLocked = isViewingOldForm;
  const isRepeatObjectivesLocked = isRepeatStage2 && repeatFlow!.objectivesChanged !== true;
  // A brand that remains the same generates no description, so the pack images are left out.
  const isRepeatKeepingDescription = isRepeatStage2 && repeatFlow!.same && !!(repeatFlow!.previousPositioning || '').trim();









  const handleGeneratePillars = useCallback(async () => {
    setIsGeneratingPillars(true);
    // Clear previous recommendations to give visual feedback that a new analysis is starting
    setAdPillars(prev => prev.map(p => ({ ...p, recommended: false, recommendationReason: undefined })));
    setError(null);
    try {
      const context = getFullContext();
      if (!context) {
        setError("Cannot generate pillars as form context is not available. Please start over.");
        setIsGeneratingPillars(false);
        return;
      }
      const worldRankings = worlds.map(w => ({
        id: w.id,
        title: w.title,
        description: w.description,
        ranking: w.ranking || 0
      })).filter(w => w.ranking > 0);

      const payload = Object.assign({}, context, {
        brandDescriptionResponse: brandDescriptionResponse,
        selected_world: worlds.find(w => w.id === selectedWorld),
        world_rankings: worldRankings
      });
      const responseData = await sendToWebhook(WEBHOOK_ACTIONS.GENERATE_PILLARS, payload);
      const rawPillars = extractArrayFromWebhookResponse(responseData);
      if (rawPillars) {
        // RENAME AND FILTER PILLARS
        // 1. Rename: Physiological->Basic Needs, Safety->Trust, Belonging->Connection, Esteem->Pride
        // 2. Remove: Self-actualisation
        // 3. Limit to top 4

        const MAPPING: { [key: string]: string } = {
          'Physiological': 'Basic Needs',
          'Safety': 'Trust',
          'Belonging': 'Connection',
          'Esteem': 'Pride'
        };
        const EXCLUDE = ['Self-actualisation', 'Self-Actualization'];

        let filteredPillars = rawPillars
          .filter((p: any) => {
            const name = p.pillar_name || p.pillar_id || p.name || p.maslow_level;
            return !EXCLUDE.some(e => name && name.toLowerCase().includes(e.toLowerCase()));
          })
          // Map names
          .map((p: any) => {
            const name = p.pillar_name || p.pillar_id || p.name || p.maslow_level;
            let newName = name;
            // Check for mapping
            for (const key in MAPPING) {
              if (name && name.toLowerCase().includes(key.toLowerCase())) {
                newName = MAPPING[key];
                break;
              }
            }
            return { ...p, pillar_name: newName, name: newName }; // Normalize name
          })
          .slice(0, 4); // Limit to 4

        setAdPillars(filteredPillars);
        // Auto-trigger recommendation after pillars are loaded
        handleRecommendPillars(filteredPillars);
      } else {
        console.warn("Could not extract pillars from response:", responseData);
        setAdPillars([]);
      }
    } catch (err) {
      // Error is already set by sendToWebhook
    } finally {
      setIsGeneratingPillars(false);
    }
  }, [sendToWebhook, brandDescriptionResponse, getFullContext, worlds, selectedWorld]);



  const handleSavePositioning = useCallback(async () => {
    if (!originalPositioning) return;
    const isChanged = editablePositioning !== originalPositioning;
    setIsEditingPositioning(false);

    if (isChanged) {
      setBrandDescriptionResponse(prev => {
        if (!prev) return null;
        const isObject = typeof prev.positioning === 'object' && prev.positioning !== null;

        const newPositioning = isObject
          ? { ...prev.positioning, [`${lang}_positioning`]: editablePositioning, english_positioning: editablePositioning }
          : editablePositioning;

        return { ...prev, positioning: newPositioning };
      });
      setPreviousPositioning(originalPositioning);
      setOriginalPositioning(editablePositioning);

      const context = getFullContext();
      if (!context) {
        setError("Cannot save positioning as form context is not available. Please start over.");
        return;
      }
      const payload = {
        ...context,
        original: originalPositioning,
        edited: editablePositioning
      };
      await sendToWebhook(WEBHOOK_ACTIONS.SAVE_EDITS_POSITIONING, payload);
    }
  }, [editablePositioning, originalPositioning, lang, sendToWebhook, getFullContext]);
  
  const handleRewriteDescription = useCallback(async (original: string, suggestions: string[]) => {
    const context = getFullContext();
    if (!context) return original;
    
    const payload = {
      ...context,
      original_description: original,
      accepted_suggestions: suggestions
    };
    
    try {
      const response = await sendToWebhook(WEBHOOK_ACTIONS.SAVE_ENHANCED_POSITIONING, payload);
      // Backend might return the revised description in different fields
      return response?.positioning || response?.revised_description || response?.revised_positioning || original;
    } catch (e) {
      console.error("Failed to rewrite description:", e);
      return original;
    }
  }, [getFullContext, sendToWebhook]);

  const handleUpdatePositioning = useCallback((newText: string) => {
    setEditablePositioning(newText);
    setOriginalPositioning(newText);
    setBrandDescriptionResponse(prev => {
      if (!prev) return null;
      const isObject = typeof prev.positioning === 'object' && prev.positioning !== null;
      const newPositioning = isObject
        ? { ...prev.positioning, [`${lang}_positioning`]: newText, english_positioning: newText }
        : newText;
      return { ...prev, positioning: newPositioning };
    });

    // Send the accepted enhanced text to n8n so it can save it to Airtable
    const context = getFullContext();
    if (context) {
      sendToWebhook(WEBHOOK_ACTIONS.SAVE_ENHANCED_POSITIONING, {
        ...context,
        enhanced: newText
      });
    }
  }, [lang, getFullContext, sendToWebhook]);

  const handleSaveSelectedPillars = useCallback(async (selectedIndices: number[]) => {
    if (selectedIndices.length === 0) return;
    setIsSavingPillars(true);
    setPillarSaveSuccess(false);
    const context = getFullContext();
    if (!context) {
      setIsSavingPillars(false);
      return;
    }

    const payload = {
      ...context,
      brandDescriptionResponse: brandDescriptionResponse,
      selected_world: worlds.find(w => w.id === selectedWorld),
      world_rankings: worlds.map(w => ({
        id: w.id,
        title: w.title,
        description: w.description,
        ranking: w.ranking || 0
      })).filter(w => w.ranking > 0),
      all_pillars: adPillars.map((p, idx) => ({
        id: p.pillar_id || p.name,
        name: p.pillar_name || p.name,
        lifestyle_problem: p.life_problem || p.lifestyle_problem,
        hook_world_snapshot: p.hook_world_snapshot,
        is_recommended: p.recommended ? "yes" : "no",
        recommendation_reason: p.recommendationReason || "",
        is_selected: selectedIndices.includes(idx) ? "yes" : "no"
      }))
    };

    try {
      await sendToWebhook(WEBHOOK_ACTIONS.SAVE_SELECTED_PILLARS, payload);
      setPillarSaveSuccess(true);
      setTimeout(() => setPillarSaveSuccess(false), 3000);
    } catch (e) {
      console.error("Failed to save selected pillars", e);
      alert("Failed to save pillars.");
    } finally {
      setIsSavingPillars(false);
    }
  }, [adPillars, getFullContext, sendToWebhook]);








  const handleAcceptAllSuggestions = useCallback(() => {
    Object.entries(suggestions).forEach(([key, value]) => {
      // A blank suggestion must not erase an answer already on the form
      const isBlank = value == null
        || (typeof value === 'string' && value.trim() === '')
        || (Array.isArray(value) && value.length === 0)
        || (typeof value === 'object' && Object.keys(value).length === 0);
      if (isBlank) return;

      // Handle nested keys (e.g. consumerDemographics.age)
      if (key.includes('.')) {
        const [parentKey, childKey] = key.split('.');
        const updateFn = (prev: any) => ({
          ...prev,
          [childKey]: value
        });

        if (category === 'fmcg') {
          updateFmcgForm(parentKey as any, updateFn);
        } else if (category === 'industrial') {
          updateIndustrialForm(parentKey as any, updateFn);
        } else if (category === 'lifestyle') {
          updateLifestyleForm(parentKey as any, updateFn);
        } else if (category === 'retail') {
          updateRetailForm(parentKey as any, updateFn);
        } else if (category === 'healthcare') {
          updateHealthcareForm(parentKey as any, updateFn);
        }
        return;
      }

      if (category === 'fmcg') {
        updateFmcgForm(key, value);
      } else if (category === 'industrial') {
        updateIndustrialForm(key, value);
      } else if (category === 'lifestyle') {
        updateLifestyleForm(key, value);
      } else if (category === 'retail') {
        updateRetailForm(key, value);
      } else if (category === 'healthcare') {
        updateHealthcareForm(key, value);
      }
    });
    setSuggestions({});
  }, [category, suggestions, updateFmcgForm, updateIndustrialForm, updateLifestyleForm, updateRetailForm, updateHealthcareForm]);

  const handleExportPDFAction = async () => {
    setIsExportingPdf(true);
    await new Promise(r => setTimeout(r, 100)); // Allow UI to update

    try {
      const activeForm = 
        category === 'fmcg' ? fmcgForm : 
        category === 'industrial' ? industrialForm :
        category === 'lifestyle' ? lifestyleForm :
        category === 'retail' ? retailForm :
        category === 'healthcare' ? healthcareForm :
        fmcgForm;
      const brandName = (activeForm as any).brandName || (activeForm as any).adBrand || (activeForm as any).brands || (activeForm as any).storeName || (activeForm as any).hospitalName || 'Brand';
      // Use editable positioning if available, otherwise from response
      const pos = editablePositioning || brandDescriptionResponse?.positioning;

      // Get recommended pillar IDs
      const recommendedPillarIds = adPillars
        .filter(p => p.recommended)
        .map(p => p.pillar_id || '')
        .filter(Boolean);

      await exportStructuredPDF(
        brandName,
        activeForm,
        adPillars,
        worlds,
        pos,
        selectedWorld,
        recommendedPillarIds,
        selectedSalesperson,
        selectedRegion,
        sparqLogo,
        worldImages
      );

    } catch (e) {
      console.error("PDF Export failed", e);
      alert("Failed to export PDF. Please check console.");
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportBrief = () => {
    // Collect all selected stories across all pillars, enriched with pillar names
    const selectedStories = adPillars.flatMap((p) =>
      (p.stories || [])
        .filter(s => s.isSelected)
        .map(s => ({ ...s, pillarName: p.pillar_name || p.pillar_id || p.name || 'Untitled Pillar' }))
    );

    const positioning = brandDescriptionResponse?.positioning ?? '';
    const brandName = 
      (category === 'fmcg' ? fmcgForm.brandName : 
       category === 'industrial' ? industrialForm.adBrand : 
       category === 'lifestyle' ? lifestyleForm.brands :
       category === 'retail' ? retailForm.storeName :
       category === 'healthcare' ? healthcareForm.hospitalName :
       '') || 'Untitled Brand';

    exportStoryBriefPDF(
      brandName,
      positioning,
      selectedStories,
      selectedSalesperson,
      selectedRegion
    );
  };

  const handleAnalyzeTranscript = useCallback(async () => {
    setIsAnalyzing(true);
    setSuggestions({});
    setError(null);

    const transcript = 
      category === 'fmcg' ? fmcgForm.fullTranscript : 
      category === 'industrial' ? industrialForm.fullTranscript :
      category === 'lifestyle' ? lifestyleForm.fullTranscript :
      category === 'retail' ? retailForm.fullTranscript :
      category === 'healthcare' ? healthcareForm.fullTranscript :
      '';
    if (!transcript || transcript.trim().length < 10) {
      setError("Transcript is too short to analyze.");
      setIsAnalyzing(false);
      return;
    }

    const formSchema = 
      category === 'fmcg' ? getInitialFormData() : 
      category === 'industrial' ? getInitialIndustrialFormData() :
      category === 'lifestyle' ? getInitialLifestyleFormData() :
      category === 'retail' ? getInitialRetailFormData() :
      category === 'healthcare' ? getInitialHealthcareFormData() :
      {};
    // We exclude some keys, but for Industrial we want to include option-based keys now
    const alwaysExcluded = ['fullTranscript', 'customerID', 'salesperson', 'notable'];

    let relevantKeys = Object.keys(formSchema).filter(k => !alwaysExcluded.includes(k));

    if (category === 'fmcg') {
      // Don't exclude demographics anymore, but we need to handle them carefully
      relevantKeys = relevantKeys.filter(k => !['demographics', 'consumerDemographics', 'psychographics'].includes(k));

      // Add flattened keys for nested objects
      relevantKeys.push(
        'notable.Look', 'notable.Feel', 'notable.Smell', 'notable.Taste',
        'consumerDemographics.age', 'consumerDemographics.gender', 'consumerDemographics.income', 'consumerDemographics.geography',
        'demographics.age', 'demographics.gender',
        'psychographics',
        'desiredImageryAttributes',
        'adObjectives', 'adFocus',
        'adObjectiveDetails', 'adFocusDetails'
      );
    } else if (category === 'industrial') {
      // For Industrial, we keep consumerAge, consumerGender etc.
      relevantKeys.push(
        'psychographicOrientation',
        'adObjectiveDetails', 'adFocusDetails'
      );
    } else if (category === 'lifestyle') {
      relevantKeys = relevantKeys.filter(k => !['emotionalOutcomeManual'].includes(k));
      relevantKeys.push('adObjectiveDetails');
    } else if (category === 'retail') {
      relevantKeys = relevantKeys.filter(k => !['shopperFeelManual'].includes(k));
      relevantKeys.push('adObjectiveDetails');
    } else if (category === 'healthcare') {
      relevantKeys = relevantKeys.filter(k => !['facilityListLink'].includes(k));
    }

    let optionsContext = "";
    if (category === 'industrial') {
      const t = industrialFormTranslations;
      optionsContext = `
        For the following keys, you MUST choose from the provided IDs/Values based on the transcript. If multiple apply and the field accepts arrays, provide an array.
        - consumerAge: ${Object.keys(t.section3.ageOptions).join(', ')}
        - consumerGender: ${Object.keys(t.section3.genderOptions).join(', ')}
        - consumerIncome: ${Object.keys(t.section3.incomeOptions).join(', ')}
        - consumerGeography: ${Object.keys(t.section3.geoOptions).join(', ')}
        - psychographicOrientation: ${Object.keys(t.section3.psychographicOptions).join(', ')}
        - showInfluencer: yes, no
        - customerInfluencerType: ${Object.keys(t.section3.influencerTypeOptions).join(', ')}
        - desiredImageryTone: ${Object.keys(t.section7.q7_1.options_tone).join(', ')}
        - desiredImageryWorld: ${Object.keys(t.section7.q7_1.options_world).join(', ')}
        - brandAsPerson: ${Object.keys(t.section7.q7_2.options).join(', ')}
        - adObjectives: ${Object.keys(t.section7.q7_3.options).join(', ')}
        - adFocus: ${Object.keys(t.section7.q7_4.options).join(', ')}

        For 'adObjectiveDetails' and 'adFocusDetails', provide a JSON object where keys are the selected objectives/focus areas, and values are specific details mentioned in the transcript (if any).
        `;
    } else if (category === 'lifestyle') {
      const ls3 = lifestyleSection3;
      const ls4 = lifestyleSection4;
      const ls7 = lifestyleSection7;
      const lifestyleOptionsStr = (Object.values(ls3.q3_3.options) as string[][]).flat().join(', ');
      optionsContext = `
        For the following keys, you MUST choose from the provided IDs/Values based on the transcript. If multiple apply and the field accepts arrays, provide an array.
        - consumerAge: ${Object.keys(ls3.consumerAgeOptions).join(', ')}
        - consumerGender: ${Object.keys(ls3.genderOptions).join(', ')}
        - consumerIncome: ${Object.keys(ls3.incomeOptions).join(', ')}
        - consumerGeography: ${Object.keys(ls3.geoOptions).join(', ')}
        - customerAge: ${Object.keys(ls3.customerAgeOptions).join(', ')}
        - customerGender: ${Object.keys(ls3.genderOptions).join(', ')}
        - customerLifestyle: ${lifestyleOptionsStr}
        - shoppingCompany: ${Object.keys(ls4.q4_3.options).join(', ')}
        - desiredTone: ${ls7.q7_1.options.tone.join(', ')}
        - desiredWorld: ${ls7.q7_1.options.world.join(', ')}
        - desiredAttributes: ${ls7.q7_1.options.attributes.join(', ')}
        - brandAsPerson: ${ls7.q7_2.options.join(', ')}
        - adObjectives: ${ls7.q7_3.options.join(', ')}
        - adImportantMessages: ${ls7.q7_4.options.join(', ')}
        - otherCustomerSegment: ${Object.keys(ls3.q3B.sub_options).join(', ')}
        - featureFounderEmployee: Yes, No

        For 'adObjectiveDetails', provide a JSON object where keys are the selected objectives and values are specific details mentioned in the transcript (if any).
        `;
    } else if (category === 'retail') {
      const r3 = retailSection3;
      const r4 = retailSection4;
      const r7 = retailSection7;
      const retailLifestyleOptionsStr = (Object.values(r3.q3_3.options) as string[][]).flat().join(', ');
      optionsContext = `
        For the following keys, you MUST choose from the provided IDs/Values based on the transcript. If multiple apply and the field accepts arrays, provide an array.
        - shopperAge: ${Object.keys(r3.consumerAgeOptions).join(', ')}
        - shopperGender: ${Object.keys(r3.genderOptions).join(', ')}
        - shopperIncome: ${Object.keys(r3.incomeOptions).join(', ')}
        - shopperGeography: ${Object.keys(r3.geoOptions).join(', ')}
        - shopperLifestyle: ${retailLifestyleOptionsStr}
        - shoppingCompany: ${Object.keys(r3.q3_4.options).join(', ')}
        - shoppingOccasion: ${r4.q4_2.options.join(', ')}
        - desiredTone: ${r7.q7_1.options.tone.join(', ')}
        - desiredWorld: ${r7.q7_1.options.world.join(', ')}
        - storeAsPerson: ${r7.q7_2.options.join(', ')}
        - adObjectives: ${r7.q7_3.options.join(', ')}
        - adImportantMessages: ${r7.q7_4.options.join(', ')}
        - otherCustomerSegment: ${Object.keys(r3.q3B.options).join(', ')}
        - ongoingOffer: Yes, No

        For 'adObjectiveDetails', provide a JSON object where keys are the selected objectives and values are specific details mentioned in the transcript (if any).
        `;
    } else if (category === 'healthcare') {
      const h3 = healthcareFormTranslations.section3;
      const h6 = healthcareFormTranslations.section6;
      optionsContext = `
        For the following keys, you MUST choose from the provided IDs/Values based on the transcript. If multiple apply and the field accepts arrays, provide an array.
        - patientAge: ${Object.keys(h3.ageOptions).join(', ')}
        - patientGender: ${Object.keys(h3.genderOptions).join(', ')}
        - patientIncome: ${Object.keys(h3.incomeOptions).join(', ')}
        - patientOrigin: ${Object.keys(h3.originOptions).join(', ')}
        - patientGeography: ${Object.keys(h3.geoOptions).join(', ')}
        - otherCustomerSegment: ${Object.keys(h3.q3B.options).join(', ')}
        - specialtyScope: ${Object.keys(h3.q3_2.scopeOptions).join(', ')}
        - treatments: ${Object.keys(h3.q3_2.options).join(', ')}, Others
        - decisionMakerLifestyle (up to 3): ${h3.q3_3.options.map(o => o.value).join(' | ')}
        - companions: ${Object.keys(h3.q3_4.options).join(', ')}
        - desiredTone: ${h6.q6_1.options.tone.join(', ')}
        - desiredWorld: ${h6.q6_1.options.world.join(', ')}
        - hospitalAsPerson: ${h6.q6_2.options.join(', ')}
        - adObjectives: ${h6.q6_3.options.join(', ')}
        - adImportantMessages: ${h6.q6_4.options.join(', ')}

        For 'adObjectiveDetails', provide a JSON object where keys are the selected objectives and values are specific details mentioned in the transcript (if any).
        `;
    } else {
      const t = formTranslations;
      const psychographicOptionsStr = Object.entries(t.section3.q3_2)
        .filter(([k]) => k.startsWith('category_'))
        .map(([k, v]) => `${k} (${v.en})`)
        .join(', ');

      optionsContext = `
        For the following keys, you MUST choose from the provided IDs/Values based on the transcript. If multiple apply and the field accepts arrays, provide an array.
        - consumerDemographics.age: ${Object.keys(t.section3.consumerAgeOptions).join(', ')}
        - consumerDemographics.gender: ${Object.keys(t.section3.genderOptions).join(', ')}
        - consumerDemographics.income: ${Object.keys(t.section3.incomeOptions).join(', ')}
        - consumerDemographics.geography: ${Object.keys(t.section3.geoOptions).join(', ')}
        - demographics.age: ${Object.keys(t.section3.customerAgeOptions).join(', ')}
        - demographics.gender: ${Object.keys(t.section3.genderOptions).join(', ')}
        - psychographics: ${psychographicOptionsStr}
        - desiredImageryTone: ${Object.keys(t.section7.q7_1.options_tone).join(', ')}
        - desiredImageryWorld: ${Object.keys(t.section7.q7_1.options_world).join(', ')}
        - desiredImageryAttributes: ${Object.keys(t.section7.q7_1.options_attributes).join(', ')}
        - consumerViewPersona: ${Object.keys(t.section7.q7_2.options).join(', ')}
        - adObjectives: ${Object.keys(t.section7.q7_4.options).join(', ')}
        - adFocus: ${Object.keys(t.section7.q7_5.options).join(', ')}

        For 'adObjectiveDetails' and 'adFocusDetails', provide a JSON object where keys are the selected objectives/focus areas, and values are specific details mentioned in the transcript (if any).
       `;
    }

    const prompt = `You are a form-filling assistant. Based on the following transcript of a conversation with a brand owner, extract information and fill in values for ALL the JSON keys listed below. The output MUST be a valid JSON object. Do not include any text before or after the JSON object.
    
${optionsContext}

${buildFollowUpInstructions(category as FormCategory)}

For all remaining text-based keys not listed above, extract the most relevant information directly from the transcript. Provide a value for each key wherever the transcript contains relevant information. Do not skip text fields even if they are not in the constrained list above - if the transcript mentions something relevant to a key, fill it in. Return an empty string only if the transcript genuinely has no information for that key.

Transcript:
---
${transcript}
---

JSON Keys to fill:
${relevantKeys.join(', ')}

Provide your response as a single JSON object. For example: {"brandName": "Brand X", "adObjectives": ["awareness", "sales"]}`;

    const properties: { [key: string]: { type: Type } } = {};
    for (const key of relevantKeys) {
      properties[key] = { type: Type.STRING }; // We use string but rely on JSON parsing for arrays
    }

    const responseSchema = {
      type: Type.OBJECT,
      properties,
    };

    try {
      const client = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
      const response = await client.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const jsonText = response.text;
      if (!jsonText) throw new Error("No response text from Gemini");

      let parsedSuggestions = JSON.parse(jsonText);

      // Post-process: ensure arrays are arrays and not strings
      const ensureArray = (val: any) => {
        if (Array.isArray(val)) return val;
        if (typeof val === 'string') {
          if (val.startsWith('[') && val.endsWith(']')) {
            try { return JSON.parse(val); } catch (e) { return [val]; }
          }
          return val.split(',').map(s => s.trim()).filter(Boolean);
        }
        return [];
      }

      const ensureString = (val: any) => {
        if (Array.isArray(val)) {
          return val.length > 0 ? String(val[0]) : '';
        }
        return String(val);
      };

      const ensureObject = (val: any) => {
        if (typeof val === 'object' && val !== null && !Array.isArray(val)) return val;
        if (typeof val === 'string') {
          try { return JSON.parse(val); } catch (e) { return {}; }
        }
        return {};
      }

      // Fields that are definitely arrays
      const arrayFields = [
        'consumerDemographics.age', 'consumerDemographics.income', 'consumerDemographics.geography',
        'demographics.age',
        'psychographics', 'adObjectives', 'adFocus',
        'consumerAge', 'consumerIncome', 'consumerGeography', 'psychographicOrientation',
        'desiredImageryAttributes',
        // Lifestyle
        'customerAge', 'customerLifestyle', 'shoppingCompany', 'desiredAttributes',
        // Retail
        'shopperAge', 'shopperIncome', 'shopperGeography', 'shopperLifestyle', 'shoppingOccasion', 'primaryCategories',
        // Healthcare
        'patientAge', 'patientIncome', 'patientOrigin', 'patientGeography', 'treatments', 'companions', 'adImportantMessages'
      ];

      const singleFields = [
        'consumerDemographics.gender', 'demographics.gender',
        'desiredImageryTone', 'desiredImageryWorld', 'brandAsPerson', 'consumerViewPersona',
        'consumerGender', 'customerInfluencerType',
        // Lifestyle
        'customerGender', 'desiredTone', 'desiredWorld',
        // Retail
        'shopperGender', 'storeAsPerson',
        // Healthcare
        'patientGender', 'hospitalAsPerson', 'specialtyScope', 'otherCustomerSegment', 'ongoingOffer', 'featureFounderEmployee'
      ];

      const objectFields = ['adObjectiveDetails', 'adFocusDetails', 'adMessageDetails'];

      for (const key in parsedSuggestions) {
        if (arrayFields.includes(key)) {
          parsedSuggestions[key] = ensureArray(parsedSuggestions[key]);
        } else if (singleFields.includes(key)) {
          parsedSuggestions[key] = ensureString(parsedSuggestions[key]);
        } else if (objectFields.includes(key)) {
          parsedSuggestions[key] = ensureObject(parsedSuggestions[key]);
        }
      }

      setSuggestions(cleanFollowUpSuggestions(category as FormCategory, parsedSuggestions));

    } catch (err) {
      console.error("AI analysis failed:", err);
      const message = (err as Error)?.message || '';
      if (/(503|429)|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand/i.test(message)) {
        setError("The AI service is very busy right now. Your transcript is safe. Please try again in a minute.");
      } else {
        setError("Failed to analyze the transcript. The AI might have returned an unexpected format.");
      }
    } finally {
      setIsAnalyzing(false);
    }
  }, [category, fmcgForm.fullTranscript, industrialForm.fullTranscript, lifestyleForm.fullTranscript, retailForm.fullTranscript, healthcareForm.fullTranscript]);


  return (
    <div className="container mx-auto p-4 sm:p-6 lg:p-8 font-sans">
      <header className="mb-8">
        <div className="flex justify-center mb-6">
          <img
            src={sparqLogo}
            alt="SPARQ Logo"
            className="h-16 sm:h-20 md:h-24 object-contain"
          />
        </div>
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold text-slate-800"><TranslatedText lang={lang} text={translations.appTitle} /></h1>
            <p className="text-slate-500 mt-1"><TranslatedText lang={lang} text={translations.appSubtitle} /></p>
          </div>
          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              onClick={handleExportPDFAction}
              disabled={isExportingPdf}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-md hover:bg-indigo-700 disabled:opacity-50 transition-colors shadow-sm text-sm font-medium"
            >
              {isExportingPdf ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Processing...</span>
                </>
              ) : (
                <>
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span>Export PDF</span>
                </>
              )}
            </button>

            {/* Export Brief — only for FULL access (story stage) users */}
            {accessLevel === ACCESS_LEVELS.FULL && (
              <button
                onClick={handleExportBrief}
                className="flex items-center gap-2 px-4 py-2 bg-white border-2 border-indigo-500 text-indigo-600 rounded-md hover:bg-indigo-50 transition-colors shadow-sm text-sm font-semibold"
                title="Export a brief PDF with selected stories only"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span>Export Brief</span>
              </button>
            )}

            <LanguageSelector lang={lang} setLang={setLang} />
          </div>
        </div>
        {loadedNotification && (
          <div className="mt-4 p-3 bg-green-100 border border-green-300 text-green-800 text-sm rounded-md shadow-sm animate-fade-in">
            {loadedNotification}
          </div>
        )}
      </header>

      <Settings
        webhookEnv={webhookEnv}
        onWebhookEnvChange={setWebhookEnv}
        isImageBased={isImageBased}
        onImageBasedChange={setIsImageBased}
        clipDuration={clipDuration}
        onClipDurationChange={setClipDuration}
        lang={lang}
        translations={translations}
      />

      {!category ? (
        <div className="bg-white p-6 rounded-lg shadow-md">
          <h2 className="text-xl font-semibold mb-6 text-center"><TranslatedText lang={lang} text={translations.selectCategory} /></h2>

          {/* Region and Salesperson Selection */}
          <div className="max-w-md mx-auto mb-8 space-y-4">
            <div>
              <label className="block text-sm font-medium text-neutral-700 mb-2">
                <TranslatedText lang={lang} text={translations.regionLabel} /> <span className="text-red-600">*</span>
              </label>
              <select
                value={selectedRegion}
                onChange={(e) => {
                  setSelectedRegion(e.target.value as Region | '');
                  setSelectedSalesperson(''); // Reset salesperson when region changes
                }}
                className="w-full rounded-xl border border-neutral-300 px-3 py-3 text-[15px] outline-none ring-neutral-300 focus:ring-2 bg-white"
              >
                <option value="">{translations.selectRegionPlaceholder[lang]}</option>
                {REGIONS.map(region => <option key={region} value={region}>{region}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-neutral-700 mb-2">
                <TranslatedText lang={lang} text={translations.salespersonLabel} /> <span className="text-red-600">*</span>
              </label>
              <select
                value={selectedSalesperson}
                onChange={(e) => setSelectedSalesperson(e.target.value)}
                disabled={!selectedRegion}
                className="w-full rounded-xl border border-neutral-300 px-3 py-3 text-[15px] outline-none ring-neutral-300 focus:ring-2 bg-white disabled:bg-slate-100 disabled:cursor-not-allowed"
              >
                <option value="">{translations.selectSalespersonPlaceholder[lang]}</option>
                {selectedRegion && REGION_SALESPERSONS[selectedRegion as Region].map(sp => (
                  <option key={sp} value={sp}>{sp}</option>
                ))}
              </select>
            </div>
          </div>

          {/* New client / Existing client, then the category buttons for a new client */}
          <div className="text-center">
            {(!selectedRegion || !selectedSalesperson) && (
              <p className="text-sm text-amber-600 mb-4">
                <TranslatedText lang={lang} text={translations.pleaseSelectRegionAndSalesperson} />
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl mx-auto">
              {(['new', 'existing'] as const).map(mode => (
                <button
                  key={mode}
                  onClick={() => {
                    if (mode === 'existing') {
                      setClientMode('existing');
                      setSearchResults([]);
                      setSearchError(null);
                      // Every account goes straight to the Existing client list. Script accounts open it on Repeat
                      // and continue a repeat campaign from there.
                      setIsExistingModalOpen(true);
                    } else {
                      setClientMode('new');
                    }
                  }}
                  disabled={!selectedRegion || !selectedSalesperson}
                  aria-pressed={clientMode === mode}
                  className={`inline-flex justify-center items-center gap-2 px-8 py-4 border border-red-700 text-base font-medium rounded-md shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${clientMode === mode ? 'bg-red-700 text-white' : 'text-red-700 bg-white hover:bg-red-700 hover:text-white disabled:hover:bg-white disabled:hover:text-red-700'}`}
                >
                  <TranslatedText lang={lang} text={mode === 'new' ? existingClientTranslations.newClient : existingClientTranslations.existingClient} />
                </button>
              ))}
            </div>
          </div>

          {clientMode === 'new' && (
          <div className="text-center mt-8 animate-fade-in">
            <div className="flex flex-col sm:flex-row justify-center flex-wrap gap-4">
              <button
                onClick={() => setCategory('fmcg')}
                disabled={!selectedRegion || !selectedSalesperson}
                className="inline-flex justify-center items-center px-8 py-4 border border-red-700 text-base font-medium rounded-md shadow-sm text-red-700 bg-white hover:bg-red-700 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-red-700"
              >
                FMCG
              </button>
              <button
                onClick={() => setCategory('industrial')}
                disabled={!selectedRegion || !selectedSalesperson}
                className="inline-flex justify-center items-center px-8 py-4 border border-red-700 text-base font-medium rounded-md shadow-sm text-red-700 bg-white hover:bg-red-700 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-red-700"
              >
                Industrial Goods
              </button>
              <button
                onClick={() => setCategory('lifestyle')}
                disabled={!selectedRegion || !selectedSalesperson}
                className="inline-flex justify-center items-center px-8 py-4 border border-red-700 text-base font-medium rounded-md shadow-sm text-red-700 bg-white hover:bg-red-700 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-red-700"
              >
                Lifestyle
              </button>
              <button
                onClick={() => setCategory('retail')}
                disabled={!selectedRegion || !selectedSalesperson}
                className="inline-flex justify-center items-center px-8 py-4 border border-red-700 text-base font-medium rounded-md shadow-sm text-red-700 bg-white hover:bg-red-700 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-red-700"
              >
                Organised Retail
              </button>
              <button
                onClick={() => setCategory('healthcare')}
                disabled={!selectedRegion || !selectedSalesperson}
                className="inline-flex justify-center items-center px-8 py-4 border border-red-700 text-base font-medium rounded-md shadow-sm text-red-700 bg-white hover:bg-red-700 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-red-700"
              >
                Healthcare and Hospitals
              </button>
            </div>
            {/* Load Past Responses belongs to new clients: it lists new-client entries only. */}
            <div className="mt-8">
              <button onClick={() => setIsLoadModalOpen(true)} className="text-indigo-600 hover:text-indigo-800 font-semibold">
                <TranslatedText lang={lang} text={translations.loadPastResponses} />
              </button>
            </div>
          </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row gap-4 mb-8">
            {!repeatFlow && (
            <SampleDataSelector
              sampleProfiles={NEW_SAMPLE_PROFILES}
              onSelect={handleSampleSelect}
              lang={lang}
              translations={translations}
              currentCategory={category}
            />
            )}
            {/* New clients only: a repeat campaign is opened from the Existing client list. */}
            {!repeatFlow && (
            <button onClick={() => setIsLoadModalOpen(true)} className="w-full sm:w-auto px-6 py-3 bg-white border border-slate-300 text-slate-700 text-base font-medium rounded-md shadow-sm hover:bg-slate-50 disabled:bg-slate-200">
              <TranslatedText lang={lang} text={translations.loadPastResponses} />
            </button>
            )}
            <button onClick={resetForm} className="w-full sm:w-auto px-6 py-3 bg-white border border-slate-300 text-slate-700 text-base font-medium rounded-md shadow-sm hover:bg-slate-50 disabled:bg-slate-200">
              <TranslatedText lang={lang} text={translations.resetForm} />
            </button>
          </div>

          {repeatFlow && (
            <>
              <ExistingClientFlow
                lang={lang}
                flow={repeatFlow}
                onChange={(patch) => setRepeatFlow(f => (f ? { ...f, ...patch } : f))}
                onConfirmPositioning={handleRepeatConfirmPositioning}
                isBusy={isStartingRepeat || isSubmitting}
              />
              {repeatFlow.step === 'editing' && (
                <p className="mb-4 text-sm text-slate-500"><TranslatedText lang={lang} text={existingClientTranslations.formIntro} /></p>
              )}
            </>
          )}

          {/* In a repeat campaign the form stays mounted but folded away: the full form shows only at stage 1 after a
              change, and stage 2 shows only its ad objective questions, locked unless "Yes". */}
          <RepeatChangeTickContext.Provider value={repeatTickContext}>
          <div
            id="repeat-form"
            className={`${isRepeatFormVisible ? '' : 'hidden'} ${isRepeatPending ? 'repeat-pending' : ''} ${isRepeatStage2 ? 'repeat-objectives-only' : ''} ${isRepeatFormLocked ? 'repeat-locked' : ''} ${isRepeatObjectivesLocked ? 'repeat-objectives-locked' : ''} ${isRepeatKeepingDescription ? 'repeat-keep-description' : ''}`}
            inert={isRepeatFormLocked}
          >
          {category === 'fmcg' && (
            <BrandForm
              form={fmcgForm}
              update={updateFmcgForm}
              lang={lang}
              isImageBased={isImageBased}
              packImages={fmcgPackImages}
              setPackImages={setFmcgPackImages}
              suggestions={suggestions as FormSuggestions}
              isAnalyzing={isAnalyzing}
              handleAnalyzeTranscript={handleAnalyzeTranscript}
              audioRecorderRef={audioRecorderRef}
              clipDuration={clipDuration}
              transcribedClips={transcribedClips}
              setTranscribedClips={setTranscribedClips}
              isSubmitting={isSubmitting}
              onSubmit={handleFormSubmit}
              onCancel={handleCancelRequest}
              selectedSalesperson={selectedSalesperson}
              onAcceptAllSuggestions={handleAcceptAllSuggestions}
            />
          )}
          {category === 'industrial' && (
            <IndustrialGoodsForm
              form={industrialForm}
              update={updateIndustrialForm}
              lang={lang}
              isImageBased={isImageBased}
              suggestions={suggestions as IndustrialFormSuggestions}
              isAnalyzing={isAnalyzing}
              handleAnalyzeTranscript={handleAnalyzeTranscript}
              audioRecorderRef={audioRecorderRef}
              clipDuration={clipDuration}
              transcribedClips={transcribedClips}
              setTranscribedClips={setTranscribedClips}
              isSubmitting={isSubmitting}
              onSubmit={handleFormSubmit}
              onCancel={handleCancelRequest}
              packImages={industrialPackImages}
              setPackImages={setIndustrialPackImages}
              selectedSalesperson={selectedSalesperson}
              onAcceptAllSuggestions={handleAcceptAllSuggestions}
            />
          )}
          {category === 'lifestyle' && (
            <LifestyleForm
              form={lifestyleForm}
              update={updateLifestyleForm}
              lang={lang}
              isImageBased={isImageBased}
              packImages={lifestylePackImages}
              setPackImages={setLifestylePackImages}
              suggestions={suggestions as any}
              isAnalyzing={isAnalyzing}
              handleAnalyzeTranscript={handleAnalyzeTranscript}
              audioRecorderRef={audioRecorderRef}
              clipDuration={clipDuration}
              transcribedClips={transcribedClips}
              setTranscribedClips={setTranscribedClips}
              isSubmitting={isSubmitting}
              onSubmit={handleFormSubmit}
              onCancel={handleCancelRequest}
              selectedSalesperson={selectedSalesperson}
              onAcceptAllSuggestions={handleAcceptAllSuggestions}
            />
          )}
          {category === 'retail' && (
            <RetailForm
              form={retailForm}
              update={updateRetailForm}
              lang={lang}
              isImageBased={isImageBased}
              packImages={retailPackImages}
              setPackImages={setRetailPackImages}
              suggestions={suggestions as any}
              isAnalyzing={isAnalyzing}
              handleAnalyzeTranscript={handleAnalyzeTranscript}
              audioRecorderRef={audioRecorderRef}
              clipDuration={clipDuration}
              transcribedClips={transcribedClips}
              setTranscribedClips={setTranscribedClips}
              isSubmitting={isSubmitting}
              onSubmit={handleFormSubmit}
              onCancel={handleCancelRequest}
              selectedSalesperson={selectedSalesperson}
              onAcceptAllSuggestions={handleAcceptAllSuggestions}
            />
          )}
          {category === 'healthcare' && (
            <HealthcareForm
              form={healthcareForm}
              update={updateHealthcareForm}
              lang={lang}
              isImageBased={isImageBased}
              packImages={healthcarePackImages}
              setPackImages={setHealthcarePackImages}
              suggestions={suggestions as any}
              isAnalyzing={isAnalyzing}
              handleAnalyzeTranscript={handleAnalyzeTranscript}
              audioRecorderRef={audioRecorderRef}
              clipDuration={clipDuration}
              transcribedClips={transcribedClips}
              setTranscribedClips={setTranscribedClips}
              isSubmitting={isSubmitting}
              onSubmit={handleFormSubmit}
              onCancel={handleCancelRequest}
              selectedSalesperson={selectedSalesperson}
              onAcceptAllSuggestions={handleAcceptAllSuggestions}
            />
          )}
          </div>
          </RepeatChangeTickContext.Provider>

          {repeatFlow && (
            <div className="mt-6">
              <RepeatFlowAction
                lang={lang}
                flow={repeatFlow}
                onToObjectives={handleRepeatToObjectives}
                onKeepPositioning={handleRepeatKeepPositioning}
                onGeneratePositioning={handleRepeatGeneratePositioning}
                isBusy={isStartingRepeat || isSubmitting}
                busyText={isStartingRepeat ? existingClientTranslations.starting : undefined}
                error={repeatError}
                onGoToQuestions={() => document.getElementById('repeat-objectives')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              />
            </div>
          )}

        </>
      )}

      {error && (
        <div className="mt-6 p-4 bg-red-100 border border-red-400 text-red-700 rounded-md">
          <strong className="font-bold"><TranslatedText lang={lang} text={translations.errorTitle} />: </strong>
          <span className="block sm:inline">{error}</span>
        </div>
      )}

      {/* In a repeat campaign the old results stay hidden until the flow's questions are answered. A generated
          description shows first on its own ('description'), with "Go to Worlds Stage" under it. */}
      {brandDescriptionResponse && !(repeatFlow && repeatFlow.step !== 'done' && repeatFlow.step !== 'description') && (
        <>
          <div id="positioning-section" />
          <PositioningStatement
            brandDescriptionResponse={brandDescriptionResponse}
            isEditingPositioning={isEditingPositioning}
            editablePositioning={editablePositioning}
            setEditablePositioning={setEditablePositioning}
            handleSavePositioning={handleSavePositioning}
            handleEditPositioning={() => setIsEditingPositioning(!isEditingPositioning)}
            isGeneratingPillars={isGeneratingPillars}
            handleGeneratePillars={handleGeneratePillars}
            hideGeneratePillars={true} // Hide the default button, we show it in Worlds section now
            onCancel={handleCancelRequest}
            onShare={() => { }}
            onExportToPdf={() => { }}
            openImageViewer={(url) => { setImageToView(url); setIsImageViewerOpen(true); }}
            viewingOriginalStory={viewingOriginalStory}
            setViewingOriginalStory={setViewingOriginalStory}
            onFreestyleStory={handleFreestyleStory}
            handleRecommendPillars={() => handleRecommendPillars()}
            isAnalyzingPillars={isAnalyzingPillars}
            handleClearRecommendations={handleClearRecommendations}
            handleTranslateStory={handleTranslateStory}
            handleTranscribeAudio={handleTranscribeAudio}
            handleSaveSelectedPillars={handleSaveSelectedPillars}
            handleToggleStorySelection={handleToggleStorySelection}
            isSavingPillars={isSavingPillars}
            pillarSaveSuccess={pillarSaveSuccess}
            lang={lang}
            rewriteDescription={handleRewriteDescription}
            onPositioningUpdate={handleUpdatePositioning}
            handleGenerateWorlds={repeatFlow?.step === 'description' ? undefined : handleGenerateWorldsInFlow}
            isGeneratingWorlds={isGeneratingWorlds}
            hasWorlds={worlds.length > 0}
            previousPositioning={previousPositioning}
            isViewingPreviousPositioning={isViewingPreviousPositioning}
            setIsViewingPreviousPositioning={setIsViewingPreviousPositioning}
          />

          {repeatFlow?.step === 'description' && (
            <RepeatGoToWorlds lang={lang} onClick={() => finishRepeatQuestions('worlds-section')} disabled={isSubmitting || isEditingPositioning} />
          )}

          {/* World Generation Section - Only show when worlds are generated */}
          {worlds.length > 0 && repeatFlow?.step !== 'description' && (
            <div id="worlds-section" className="mt-8 bg-white p-5 sm:p-6 rounded-lg shadow-md animate-fade-in border-t-4 border-emerald-600">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
                <div className="flex items-center gap-3">
                  <h2 className="text-2xl font-bold text-slate-900">Brand Worlds</h2>
                  {isAnalyzingWorlds && (
                    <div className="flex items-center gap-2 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-100 shadow-sm animate-pulse">
                      <div className="loader w-3 h-3 border-emerald-600 border-t-transparent"></div>
                      <span className="text-[10px] uppercase tracking-widest font-bold text-emerald-700">Analysing Top Worlds...</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 w-full sm:w-auto">
                  <button
                    onClick={handleClearWorldRecommendations}
                    className="flex-1 sm:flex-none h-[52px] px-6 border-2 border-emerald-700 text-[13px] font-black rounded-xl shadow-sm text-emerald-700 bg-white hover:bg-emerald-50 transition-colors uppercase tracking-wider"
                  >
                    Clear Recommendations
                  </button>
                  <button
                    onClick={() => handleRecommendWorlds()}
                    disabled={isAnalyzingWorlds}
                    className="flex-1 sm:flex-none h-[52px] px-6 bg-emerald-700 text-white text-[13px] font-black rounded-xl shadow-md hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-500 transition-colors uppercase tracking-wider"
                  >
                    Analyse Worlds (Top 2)
                  </button>
                </div>
              </div>

              <div className="relative">
                <div className="space-y-6">
                  {/* Show analyzing indicator if blur is dismissed */}
                  {isAnalyzingWorlds && userDismissedWorldsBlur && (
                    <div className="flex items-center justify-center py-4 bg-emerald-50 rounded-lg border border-emerald-100 mb-4 animate-pulse">
                      <div className="loader mr-3 border-emerald-700 border-t-transparent w-6 h-6"></div>
                      <span className="font-bold text-emerald-800 tracking-tight">AI is analyzing worlds to find the best fit...</span>
                    </div>
                  )}

                  {/* 2x2 Grid for Worlds - Recommended worlds get more prominence */}
                  <div className="relative">
                    {/* Blur Overlay */}
                    {((isAnalyzingWorlds || Object.values(generatingImages).some(v => v)) && !userDismissedWorldsBlur) && (
                      <div className="absolute inset-x-0 inset-y-0 z-20 flex flex-col items-center justify-center bg-slate-100/40 backdrop-blur-md rounded-xl border border-white/50 shadow-inner overflow-hidden animate-fade-in px-4 text-center">
                        <button
                          onClick={() => setUserDismissedWorldsBlur(true)}
                          className="absolute top-4 right-4 bg-white hover:bg-slate-50 p-2 rounded-full shadow-lg text-slate-700 font-bold text-xs transition-all hover:scale-105 flex items-center gap-1 border border-slate-200 z-30"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                          Read World Text
                        </button>

                        <div className="flex flex-col items-center">
                          <div className="relative mb-6">
                            <div className="w-16 h-16 border-4 border-slate-200 rounded-full"></div>
                            <div className="w-16 h-16 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin absolute top-0 left-0"></div>
                            <div className="absolute inset-0 flex items-center justify-center text-2xl">✨</div>
                          </div>
                          <h3 className="text-xl font-bold text-slate-800">Visualizing Best Worlds...</h3>
                          <p className="text-slate-600 mt-2 max-w-sm">
                            Our AI is generating photorealistic previews for the worlds that best fit your brand.
                          </p>
                          <div className="mt-4 flex gap-1">
                            <div className="w-2 h-2 bg-emerald-600 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
                            <div className="w-2 h-2 bg-emerald-600 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                            <div className="w-2 h-2 bg-emerald-600 rounded-full animate-bounce"></div>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className={`grid grid-cols-1 md:grid-cols-2 gap-6 transition-all duration-700 ${((isAnalyzingWorlds || Object.values(generatingImages).some(v => v)) && !userDismissedWorldsBlur) ? 'filter blur-sm pointer-events-none select-none' : ''}`}>
                      {worlds.map((world) => {
                        const hasRecommendations = worlds.some(w => w.recommended);
                        const isRecommended = world.recommended;

                        return (
                          <div
                            key={world.id}
                            className={`p-5 border-2 rounded-xl transition-all duration-300 flex flex-col min-h-[280px] ${selectedWorld === world.id
                              ? 'border-indigo-600 bg-gradient-to-br from-indigo-50 to-white ring-4 ring-indigo-200 shadow-2xl transform scale-[1.03] z-10'
                              : isRecommended
                                ? 'border-emerald-500 bg-gradient-to-br from-emerald-50 to-emerald-100 ring-2 ring-emerald-400 shadow-lg transform scale-[1.02]'
                                : hasRecommendations
                                  ? 'border-slate-200 bg-slate-50 opacity-60 hover:opacity-80'
                                  : 'border-slate-200 hover:border-teal-300 bg-white hover:shadow-md'
                              } `}
                          >
                            {world.isEditing ? (
                              <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="text"
                                  value={world.title}
                                  onChange={(e) => handleWorldFieldChange(world.id, 'title', e.target.value)}
                                  className="w-full p-2 border border-slate-300 rounded-md font-bold"
                                  placeholder="World Title"
                                />
                                <textarea
                                  value={world.description}
                                  onChange={(e) => handleWorldFieldChange(world.id, 'description', e.target.value)}
                                  className="w-full p-2 border border-slate-300 rounded-md text-sm"
                                  placeholder="World Description"
                                  rows={3}
                                />
                                <input
                                  type="text"
                                  value={world.hook || ''}
                                  onChange={(e) => handleWorldFieldChange(world.id, 'hook', e.target.value)}
                                  className="w-full p-2 border border-slate-300 rounded-md text-xs italic"
                                  placeholder="Hook (optional)"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    onClick={() => handleWorldEditToggle(world.id, false)}
                                    className="px-3 py-1 bg-indigo-600 text-white text-xs rounded-md hover:bg-indigo-700"
                                  >
                                    Done
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="cursor-pointer flex flex-col h-full" onClick={() => setSelectedWorld(world.id)}>
                                <div className="flex flex-col mb-2 gap-2">
                                  <div className="flex flex-wrap gap-2 items-center">
                                    {world.recommended && (
                                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-1 rounded-full border border-emerald-200 animate-pulse uppercase tracking-tighter">
                                        ⭐ Recommended
                                      </span>
                                    )}
                                    {selectedWorld === world.id && (
                                      <span className="text-xs font-black text-indigo-700 bg-indigo-100 px-3 py-1 rounded-full border-2 border-indigo-300 shadow-sm flex items-center gap-1 uppercase tracking-tighter">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor">
                                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                                        </svg>
                                        Active Selected
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex justify-between items-start">
                                    <h4 className={`font-bold text-slate-800 line-clamp-2 pr-4 ${isRecommended ? 'text-xl' : 'text-lg'} `}>{world.title}</h4>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); handleWorldEditToggle(world.id, true); }}
                                      className="text-slate-400 hover:text-indigo-600 p-1 flex-shrink-0"
                                    >
                                      <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                      </svg>
                                    </button>
                                  </div>
                                </div>
                                <p className={`mt-2 text-slate-600 leading-relaxed overflow-hidden ${isRecommended ? 'text-sm' : 'text-xs'} line-clamp-3 min-h-[48px]`}>
                                  {world.description}
                                </p>
                                {world.hook && <p className="text-slate-500 mt-2 text-[10px] italic line-clamp-1">Hook: {world.hook}</p>}
                                {world.recommended && world.recommendationReason && (
                                  <p className="mt-3 text-[13px] text-emerald-700 font-medium bg-emerald-50 p-3 rounded-xl border border-emerald-200 line-clamp-3">
                                    <strong className="text-emerald-800">💡 Why:</strong> {world.recommendationReason}
                                  </p>
                                )}

                                <div className="mt-4 flex items-center gap-3">
                                  <button
                                    onClick={(e) => { e.stopPropagation(); generateWorldImage(world); }}
                                    disabled={generatingImages[world.id]}
                                    className="text-xs bg-indigo-50 text-indigo-600 px-3 py-1.5 rounded-md border border-indigo-200 hover:bg-indigo-100 disabled:bg-slate-100 disabled:text-slate-400 flex items-center gap-1 font-medium transition-colors"
                                  >
                                    {generatingImages[world.id] && <div className="loader w-3 h-3 border-indigo-600 border-t-transparent"></div>}
                                    {generatingImages[world.id] ? "Generating..." : "Generate Preview"}
                                  </button>

                                  <div className="ml-auto flex items-center gap-1.5 bg-slate-100/80 rounded-xl p-1 border border-slate-200 shadow-inner">
                                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest pl-2 pr-1">Rank:</span>
                                    <div className="flex gap-1">
                                      {[1, 2, 3, 4].map(num => (
                                        <button
                                          key={num}
                                          onClick={(e) => { e.stopPropagation(); handleRankWorld(world.id, world.ranking === num ? undefined : num); }}
                                          className={`w-9 h-9 flex items-center justify-center rounded-lg text-sm font-black transition-all ${world.ranking === num
                                            ? 'bg-emerald-600 text-white shadow-lg transform scale-105 z-10'
                                            : 'text-slate-400 hover:bg-slate-200 hover:text-slate-600'
                                            } `}
                                        >
                                          {num}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                </div>

                                {worldImages[world.id] && (
                                  <div className="mt-3 relative group">
                                    <img
                                      src={worldImages[world.id]}
                                      alt={world.title}
                                      className={`w-full h-auto rounded-lg shadow-md cursor-pointer hover:opacity-95 transition-opacity ${isRecommended ? 'max-h-80' : 'max-h-48'} object-cover`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setImageToView(worldImages[world.id]);
                                        setIsImageViewerOpen(true);
                                      }}
                                    />
                                    <a
                                      href={worldImages[world.id]}
                                      download={`world-${world.id}.png`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="absolute top-2 right-2 bg-white/80 p-1.5 rounded-full shadow-sm hover:bg-white text-slate-700 opacity-0 group-hover:opacity-100 transition-opacity"
                                      title="Download Image"
                                    >
                                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                      </svg>
                                    </a>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div> {/* end grid */}
                  </div> {/* end relative container for blur */}

                  {/* Custom World Generation */}
                  <div className="mt-4 p-4 bg-slate-50 rounded-md border border-slate-200" onClick={(e) => e.stopPropagation()}>
                    <h4 className="font-semibold text-slate-700 mb-2">Create Custom World</h4>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        id="custom-world-prompt"
                        placeholder="Describe the world you want to create..."
                        className="flex-1 h-12 px-4 border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-transparent text-sm shadow-inner"
                      />
                      <button
                        onClick={() => {
                          const input = document.getElementById('custom-world-prompt') as HTMLInputElement;
                          if (input.value) handleCreateCustomWorld(input.value);
                        }}
                        disabled={isGeneratingCustomWorld}
                        className="h-12 px-6 bg-teal-600 text-white font-bold rounded-xl hover:bg-teal-700 disabled:bg-teal-400 flex items-center justify-center shadow-md transition-all active:scale-95 uppercase tracking-wide text-xs"
                      >
                        {isGeneratingCustomWorld ? (
                          <>
                            <div className="loader w-4 h-4 mr-2 border-2"></div>
                            Creating...
                          </>
                        ) : (
                          "Create"
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Optional Remarks */}
                  <div className="mt-4 p-4 bg-slate-50 rounded-md border border-slate-200" onClick={(e) => e.stopPropagation()}>
                    <h4 className="font-semibold text-slate-700 mb-2">Optional Remarks</h4>
                    <textarea
                      value={worldRemarks}
                      onChange={(e) => setWorldRemarks(e.target.value)}
                      placeholder="Add any additional notes or instructions for these rankings..."
                      rows={2}
                      className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-transparent text-sm shadow-inner resize-none bg-white"
                    />
                  </div>

                  <div className="mt-10 pt-8 border-t border-slate-200">
                    {/* Bouncing callout — visible until form is submitted */}
                    {!worldSubmitted && (
                      <div className="flex justify-center mb-4">
                        <div className="animate-bounce inline-flex items-center gap-2 bg-violet-600 text-white text-sm font-semibold px-4 py-2 rounded-full shadow-md">
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
                          </svg>
                          Rank worlds and submit form.
                        </div>
                      </div>
                    )}

                    {/* Thank you message — visible after submission */}
                    {worldSubmitted && (
                      <div className="flex justify-center mb-4">
                        <div className="inline-flex items-center gap-2 bg-emerald-50 text-emerald-700 border border-emerald-200 text-sm font-semibold px-4 py-2 rounded-full shadow-sm">
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                          </svg>
                          Thank you, your form has been submitted!
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3 w-full">
                      {(() => {
                        const hasRankedAny = worlds.some(w => (w.ranking || 0) > 0);
                        return (
                          <button
                            onClick={async () => {
                              setIsSavingWorlds(true);
                              setWorldSaveSuccess(false);
                              try {
                                const context = getFullContext();
                                // Repeat campaign: the carried-over worlds go into the new session's Worlds column first.
                                if (context) await saveRepeatOldWorlds(context);
                                const rankedWorlds = worlds.filter(w => (w.ranking || 0) > 0).sort((a, b) => (a.ranking || 0) - (b.ranking || 0));

                                const rankingsMap: Record<string, string> = {};
                                rankedWorlds.forEach(w => {
                                  rankingsMap[`rank_${w.ranking} `] = w.title;
                                });

                                await sendToWebhook("save_worlds", {
                                  ...context,
                                  ...rankingsMap,
                                  optional_remarks: worldRemarks,
                                  all_worlds: worlds.map(w => ({
                                    id: w.id,
                                    title: w.title,
                                    description: w.description,
                                    is_custom: !!w.isCustom,
                                    is_recommended: w.recommended ? "yes" : "no",
                                    recommendation_reason: w.recommendationReason || "",
                                    user_rank: w.ranking || 0
                                  }))
                                });
                                setWorldSubmitted(true);
                              } catch (e) {
                                console.error("Failed to save worlds", e);
                              } finally {
                                setIsSavingWorlds(false);
                              }
                            }}
                            disabled={isSavingWorlds || !hasRankedAny}
                            className={`w-full sm:flex-1 h-[52px] border-2 font-black rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 uppercase tracking-wider text-[13px] relative group ${hasRankedAny ? 'bg-white border-emerald-600 text-emerald-700 hover:bg-emerald-50' : 'bg-slate-100 border-slate-300 text-slate-400 cursor-not-allowed'} disabled:opacity-50`}
                          >
                            {isSavingWorlds ? (
                              <div className="loader border-[#10b981] border-t-transparent w-5 h-5 !border-2"></div>
                            ) : (
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                              </svg>
                            )}
                            <span>{isSavingWorlds ? 'Saving...' : accessLevel === ACCESS_LEVELS.WORLD_ONLY ? 'Save Rankings and Submit Form' : 'Save Rankings'}</span>
                          </button>
                        );
                      })()}

                      {accessLevel !== ACCESS_LEVELS.WORLD_ONLY && (
                        <button
                          onClick={handleGeneratePillars}
                          disabled={isGeneratingPillars || !selectedWorld}
                          className="w-full sm:flex-[1.5] h-[52px] bg-emerald-700 text-white text-[13px] font-black rounded-xl shadow-lg hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-500 transition-all flex items-center justify-center gap-2 uppercase tracking-wider"
                        >
                          {isGeneratingPillars && <div className="loader border-white border-t-transparent w-5 h-5"></div>}
                          {isGeneratingPillars ? 'Generating...' : 'Generate Ad Pillars'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {adPillars.length > 0 && (
        <div className="mt-2 pt-8 border-t-2 border-slate-100">
          <AdCreative
            adPillars={adPillars}
            lang={lang}
            accessLevel={accessLevel}
            handleGenerateStories={handleGenerateStories}
            handlePillarEditToggle={handlePillarEditToggle}
            handlePillarFieldChange={handlePillarFieldChange}
            handleSavePillar={(pIdx) => handleUpdatePillar(pIdx, adPillars[pIdx])}
            handleStoryEditToggle={handleStoryEditToggle}
            handleStoryFieldChange={handleStoryFieldChange}
            handleSaveStory={handleSaveStory}
            handleUpdateStory={handleUpdateStory}
            handleNavigateVersion={handleNavigateVersion}
            handleToggleViewOriginal={handleToggleViewOriginal}
            onCancel={handleCancelRequest}
            onShare={() => { }}
            onExportToPdf={() => { }}
            openImageViewer={(url) => { setImageToView(url); setIsImageViewerOpen(true); }}
            viewingOriginalStory={viewingOriginalStory}
            setViewingOriginalStory={setViewingOriginalStory}
            onFreestyleStory={handleFreestyleStory}
            handleRecommendPillars={() => handleRecommendPillars()}
            isAnalyzingPillars={isAnalyzingPillars}
            handleClearRecommendations={handleClearRecommendations}
            handleTranslateStory={handleTranslateStory}
            handleTranscribeAudio={handleTranscribeAudio}
            handleSaveSelectedPillars={handleSaveSelectedPillars}
            handleToggleStorySelection={handleToggleStorySelection}
            isSavingPillars={isSavingPillars}
            pillarSaveSuccess={pillarSaveSuccess}
            handleEvaluateStories={handleEvaluateStories}
            handleRetryEvaluationSave={handleRetryEvaluationSave}
          />
        </div>
      )}

      <LoadResponsesModal
        isOpen={isLoadModalOpen}
        onClose={() => setIsLoadModalOpen(false)}
        onLoad={loadFullSubmission}
        lang={lang}
        regions={REGIONS}
        regionSalespersons={REGION_SALESPERSONS}
        selectedRegion={selectedRegion}
        selectedSalesperson={selectedSalesperson}
        searchResults={searchResults}
        isLoadingUsers={false}
        isSearching={isSearching}
        isLoadingFullSubmission={isLoadingFullSubmission}
        error={searchError}
        searchDiscussions={searchClients}
        category={category}
        defaultFilter="new"
        filterOptions={['new']}
      />

      {/* Existing client list: the same search, with All / Repeat / New. A new row starts a repeat campaign. A repeat
          row: a script account (list opens on Repeat) continues that campaign (the review view, same session); a
          salesperson chooses "Open this campaign" (the same review view) or "Start a new campaign from it" (a 3rd
          campaign). */}
      <LoadResponsesModal
        isOpen={isExistingModalOpen}
        onClose={() => setIsExistingModalOpen(false)}
        onLoad={(submission) => isScriptAccount && submission.isRepeat
          ? loadFullSubmission(submission)
          : loadFullSubmission(submission, { asRepeat: true })}
        lang={lang}
        regions={REGIONS}
        regionSalespersons={REGION_SALESPERSONS}
        selectedRegion={selectedRegion}
        selectedSalesperson={selectedSalesperson}
        searchResults={searchResults}
        isLoadingUsers={false}
        isSearching={isSearching}
        isLoadingFullSubmission={isLoadingFullSubmission}
        error={searchError}
        searchDiscussions={searchClients}
        category={category}
        title={existingClientTranslations.modalTitle}
        loadLabel={existingClientTranslations.openClient}
        defaultFilter={isScriptAccount ? 'repeat' : 'all'}
        actionsFor={(submission) => submission.isRepeat && !isScriptAccount
          ? [
              { label: existingClientTranslations.openCampaign, onLoad: () => loadFullSubmission(submission) },
              { label: existingClientTranslations.startFromCampaign, onLoad: () => loadFullSubmission(submission, { asRepeat: true }) },
            ]
          : [{
              label: existingClientTranslations.openClient,
              onLoad: () => isScriptAccount && submission.isRepeat
                ? loadFullSubmission(submission)
                : loadFullSubmission(submission, { asRepeat: true }),
            }]}
      />

      {isImageViewerOpen && imageToView && (
        <div className="modal-overlay" onClick={() => setIsImageViewerOpen(false)}>
          <div className="bg-white p-4 rounded-lg shadow-xl max-w-4xl w-full" onClick={(e) => e.stopPropagation()}>
            <img src={imageToView} alt="Full size preview" className="w-full h-auto object-contain max-h-[80vh]" />
            <button onClick={() => setIsImageViewerOpen(false)} className="mt-4 w-full px-6 py-2 bg-slate-200 rounded-md shadow hover:bg-slate-300">Close</button>
          </div>
        </div>
      )}

      <footer className="text-center mt-12 text-sm text-slate-500">
        <p><TranslatedText lang={lang} text={translations.footerText} /></p>
      </footer>
    </div>
  );
}

export default App;
