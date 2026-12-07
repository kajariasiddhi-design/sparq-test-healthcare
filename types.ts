/**
 * DATA DEFINITIONS (TYPES)
 * 
 * WHAT THIS FILE DOES:
 * - This is the "Dictionary" of the app.
 * - It defines exactly what a "Story," a "Brand," or a "Salesperson" looks like in the app's memory.
 * - Helps ensure that different parts of the app don't get confused about what data they are handling.
 */

export type Language = 'en' | 'hi' | 'ta' | 'te' | 'gu';

export interface MultilingualText {
  en: string;
  hi: string;
  ta: string;
  te: string;
  gu: string;
  [key: string]: string;
}

export enum QuestionType {
  TEXT = 'text',
  TEXTAREA = 'textarea',
  RADIO = 'radio',
}

export interface Option {
  value: string;
  label: MultilingualText;
  description?: MultilingualText;
}

export interface Question {
  id: string;
  text: MultilingualText;
  type: QuestionType;
  placeholder?: MultilingualText;
  options?: Option[];
}

export interface AdPillar {
  // New format from webhook
  pillar_id?: string;
  pillar_name?: string;
  world_id?: string;
  maslow_level?: string;
  functional_problem_source?: string;
  lifestyle_problem?: string; // Keep for backward compatibility
  life_problem?: string; // New field from latest webhook response
  hook_world_snapshot?: string;

  // Old format
  name?: string;
  why_it_matters?: string;
  genres?: string[];
  settings?: string[];

  // UI state management
  stories?: Story[];
  isGeneratingStories?: boolean;
  isEvaluatingStories?: boolean;   // Story evaluation running for this pillar
  evaluationError?: string;        // Shown under the Evaluate button when a run fails
  evaluationSaveStatus?: 'saving' | 'saved' | 'failed'; // Saving the latest run to Airtable (via n8n)
  isEditing?: boolean;
  originalPillar?: AdPillar;

  // Recommendation
  recommended?: boolean;
  recommendationReason?: string;
  isSelected?: boolean;
  error?: string;
}

export interface World {
  id: string;
  title: string;
  description: string;
  hook?: string;
  isEditing?: boolean;
  isCustom?: boolean;
  recommended?: boolean;
  recommendationReason?: string;
  ranking?: number;
}

export interface ProductOrProcessWindow {
  include?: boolean;
  window_type?: string;
  shots?: string[];
  claim_handle?: string;
}

export interface Frame {
  frame_no?: number;
  beat?: string;
  scene_heading?: string;
  scene?: string; // Added for flexibility
  visual_action?: string;
  action?: string; // Added for flexibility
  camera_notes?: string;
  dialogue?: string;
  vo?: string;
  sfx_music?: string;
  on_screen_text?: string;
  product_or_process_window?: ProductOrProcessWindow;
  rtb_supers?: string[];
}

export interface Story {
  // Old format (make optional)
  id?: string;
  title?: string;
  setting?: string;
  storyline?: string;
  signature_device?: string;

  // New storyboard format
  pillar_id?: string;
  genre?: string; // Common field
  overview?: string;
  logline?: string;
  frames?: Frame[];
  ending_moment?: string;
  tagline?: string;
  tagline_source_line?: string;
  brand_device?: string;
  compliance_notes?: string;

  // Additional field for narrative story text (no frames)
  story?: string;

  // UI state management
  isEditing?: boolean;
  originalStory?: Story;
  versions?: Story[];
  currentVersionIndex?: number; // -1 means current/latest, 0+ is index in versions array
  visuals?: Visuals;
  isGeneratingSketch?: boolean;
  videoUrl?: string;
  isGeneratingVideo?: boolean;
  videoReadyToFetch?: boolean;
  isFetchingVideo?: boolean;
  isUpdating?: boolean; // For new update feature
  isViewingOriginal?: boolean; // For toggling between original and latest
  isTranslating?: boolean; // For translation loading state
  isSelected?: boolean; // For selecting stories in Export Brief
  error?: string; // Local error message
  evaluation?: StoryEvaluation; // Latest story evaluation (kept in the browser only)
}

// ---------------------------------------------------------------------------
// STORY EVALUATIONS
// Keys match the two agent schemas in "SparQ story evals test (5)" exactly.
// ---------------------------------------------------------------------------

export type HygieneStatus = 'PASS' | 'NEEDS DISCLAIMER' | 'FAIL';

export interface HygieneEvaluation {
  regulation?: { status: HygieneStatus; reason?: string; regulation_cited?: string; disclaimer_wording?: string };
  denigration?: { status: 'PASS' | 'FAIL'; reason?: string; suggested_fix?: string };
  disclaimers_and_substantiation?: { status: HygieneStatus; reason?: string; disclaimer_wording?: string };
  hygiene_overall?: HygieneStatus; // returned by the agent, not shown
}

export interface PositioningEvaluation {
  positioning_fit?: { score: number; what_fits?: string; what_pulls_against?: string[] };
  priority_message?: { score: number; what_lands?: string; what_is_missing?: string[]; coverage?: 'full' | 'partial' | 'no' };
}

export interface CreativeEvaluation {
  creative_quality?: {
    resonance_with_tg?: { score: number; note?: string };
    brand_recall?: { score: number; note?: string };
    overall?: number;
  };
  production_load?: {
    characters?: number; locations?: number; scenes?: number; shots?: number; transitions?: number;
    complexity?: 'Low' | 'Medium' | 'High';
    what_drives_the_count?: string;
    visual_clarity?: { rating?: 'High' | 'Medium' | 'Low'; what_is_vague?: string[] };
  };
  language_check?: { has_errors?: boolean; errors?: { written?: string; issue?: string; correct?: string }[] };
}

export interface StoryEvaluation {
  story_number: number;
  story_title: string;
  hygiene?: HygieneEvaluation;        // absent if the hygiene call failed
  positioning?: PositioningEvaluation; // absent if the qualitative call failed
  creative?: CreativeEvaluation;       // absent if the qualitative call failed
  hygieneError?: string;
  qualitativeError?: string;
  evaluatedAt: string;   // ISO time, shown as "Graded …"
  model: string;
  gradedScript: string;  // the exact script text graded, to spot edits made afterwards
}


export interface Visuals {
  sketchImage: string;
}


// Updated based on the new questionnaire structure
export interface NewFormData {
  customerID?: string;
  salesperson: string;
  // Section 1
  brandName: string;
  adBrand: string;
  productName: string;
  productType: 'food' | 'non-food' | '';
  productPackForm: string;
  productPackFormOther: string;
  brandSpecial: string;

  // Origin & Heritage
  foundedYear: string;
  founder: string;
  brandRegions: string;
  notable: {
    Look: string;
    Feel: string;
    Smell: string;
    Taste: string;
  };
  uniqueProcesses: string;
  uniqueIngredients: string;
  uniqueOther: string;
  consumerProblem: string;

  // Target Customer
  demographics: { // Primary Customer (buyer)
    age: string[];
    gender: string;
    genderOther: string;
  };
  consumerDemographics: { // Primary Consumer (user)
    age: string[];
    gender: string;
    genderOther: string;
    income: string[];
    geography: string[];
  };
  psychographics: string[];

  // Brand Personality & Usage
  brandAsPerson: string;
  usage: string;

  // Benefit & Experience
  functionalBenefits: string;
  competitorBenefitDifference: string;
  consumerExperienceAfter: string;

  // Competition & Pricing
  competitors: string;

  // Desired Perception & Ad Objectives
  desiredImageryTone: string;
  desiredImageryWorld: string;
  desiredImageryAttributes: string[];
  desiredViewOther: string;
  consumerViewPersona: string;
  consumerViewPersonaOther: string;
  adObjectives: string[];
  adObjectiveDetails: { [key: string]: string };
  adFocus: string[];
  adFocusDetails: { [key: string]: string };
  dialogueLanguage: string;

  // New field for transcript
  fullTranscript: string;
}

export interface IndustrialFormData {
  customerID?: string;
  salesperson: string;
  productPackForm: string;
  productPackFormOther: string;

  // Section 1
  brandSpecial: string;
  brands: string;
  adBrand: string;
  productName: string;

  // Section 2
  founder: string;
  foundedYear: string;
  brandRegions: string;
  aspect_look: string;
  aspect_feel: string;
  aspect_materials: string;
  aspect_tech: string;
  aspect_skill: string;
  certifications: string;

  // Section 3
  consumerAge: string[];
  consumerGender: string;
  consumerIncome: string[];
  consumerGeography: string[];
  psychographicOrientation: string[];
  consumerProblem: string;
  customerInfluencer: string;
  showInfluencer: string;
  customerInfluencerType: 'freelancer' | 'enterprise' | '';

  // Section 4
  usage: string;

  // Section 5
  benefits: string;
  competitorBenefitDifference: string;
  consumerExperienceAfter: string;

  // Section 6
  competitors: string;

  // Section 7
  desiredImageryTone: string;
  desiredImageryWorld: string;
  desiredImageryAttributes: string[];
  brandAsPerson: string;
  brandAsPersonOther: string;
  adObjectives: string[];
  adObjectiveDetails: { [key: string]: string };
  adFocus: string[];
  adFocusDetails: { [key: string]: string };
  dialogueLanguage: string;

  // Section 8
  packagingDetails: string;
  productAppearance: string;

  fullTranscript: string;
}

export interface LifestyleFormData {
  customerID?: string;
  salesperson: string;
  
  // Section 1: Product Showcase
  brandSpecial: string;
  brands: string;
  adBrand: string;
  productName: string;
  subCategory: string[];
  subCategoryOther?: string;

  // Section 2: Origin & Heritage
  founder: string;
  foundedYear: string;
  brandRegions: string;
  specialLook: string;
  specialMaterials: string;
  specialTech: string;
  specialCollections: string;
  specialOthers?: string;
  certifications: string;

  // Section 3: Target Audience
  consumerAge: string[];
  consumerGender: string;
  consumerIncome: string[];
  consumerGeography: string[];
  consumerProblem: string;
  
  customerAge: string[];
  customerGender: string;
  customerLifestyle: string[];
  otherCustomerSegment?: 'No other segments' | 'Kids' | 'Others' | '';
  otherCustomerSegmentBrief?: string;

  // Section 4: Brand Usage
  usageOccasions: string;
  shoppingExperience: string;
  shoppingCompany: string[];
  shoppingCompanyOtherBrief?: string;

  // Section 5: Benefit & Experience
  keyBenefits: string;
  competitorDifference: string;
  emotionalOutcome: string;
  emotionalOutcomeManual?: string;

  // Section 6: Competition
  competitors: string;

  // Section 7: Desired Perception
  desiredTone: string;
  desiredWorld: string;
  desiredAttributes: string[];
  desiredAttributesOther?: string;
  brandAsPerson: string;
  brandAsPersonOther?: string;
  adObjectives: string[];
  adObjectiveDetails: { [key: string]: string };
  adImportantMessages: string[];
  adMessageDetails: { [key: string]: string };
  featureStore: 'Yes' | 'No' | '';
  featureFounderEmployee: 'Yes' | 'No' | '';
  featureFounderEmployeeBrief?: string;
  dialogueLanguage: string;

  storesListLink?: string;

  fullTranscript: string;
}

export interface RetailFormData {
  customerID?: string;
  salesperson: string;

  // Section 1: Product Showcase
  brandSpecial: string;
  storeName: string;
  primaryCategories: string[];
  primaryCategoriesOther?: string;
  storeCountRegions: string;

  // Section 2: Origin & Heritage
  founder: string;
  foundedYear: string;
  regions: string;
  specialRange: string;
  specialAmbience: string;
  specialValue: string;
  specialService: string;
  specialOthers?: string;
  recognitions: string;

  // Section 3: Target Audience
  shopperAge: string[];
  shopperGender: string;
  shopperIncome: string[];
  shopperGeography: string[];
  shopperCoreNeed: string;
  shopperLifestyle: string[];
  shoppingCompany: string[];
  shoppingCompanyOther?: string;
  otherCustomerSegment?: 'No other segments' | 'Kids' | 'Others' | '';
  otherCustomerSegmentBrief?: string;

  // Section 4: Shopping Experience
  shopperJourney: string;
  shoppingOccasion: string[];
  shoppingOccasionOther?: string;
  
  // Section 5: Benefit & Experience
  keyBenefits: string;
  competitorStandout: string;
  shopperFeel: string;
  shopperFeelManual?: string;

  // Section 6: Competition
  competitors: string;

  // Section 7: Desired Perception
  desiredTone: string;
  desiredWorld: string;
  storeAsPerson: string;
  storeAsPersonOther?: string;
  adObjectives: string[];
  adObjectiveDetails: { [key: string]: string };
  adImportantMessages: string[];
  adMessageDetails: { [key: string]: string };
  ongoingOffer: 'Yes' | 'No' | '';
  offerDetails?: string;
  dialogueLanguage: string;

  storesListLink?: string;
  fullTranscript: string;
}

export interface HealthcareFormData {
  customerID?: string;
  salesperson: string;

  // Section 1: Hospitals / healthcare service Showcase
  brandSpecial: string;
  hospitalName: string;
  facilityCountRegions: string;
  primarySpecialties: string;

  // Section 2: Origin & Heritage
  founder: string;
  foundedYear: string;
  specialAilments: string;
  specialDoctors: string;
  specialTechnology: string;
  specialValue: string;
  specialDiagnosisTime: string;
  specialService: string;
  specialOthers?: string;
  recognitions: string;

  // Section 3: Target Audience
  patientAge: string[];
  patientGender: string;
  patientIncome: string[];
  patientOrigin: string[];
  patientGeography: string[];
  otherCustomerSegment?: 'No other segments' | 'Kids' | 'Others' | '';
  otherCustomerSegmentBrief?: string;
  specialtyScope: 'Multi-specialty' | 'Single / select specialties or clinics' | '';
  treatments: string[];
  treatmentsOther?: string;
  decisionMakerLifestyle: string[];
  companions: string[];
  companionsOther?: string;

  // Section 4: Benefit & Experience
  keyBenefits: string;
  competitorStandout: string;
  patientFeel: string;

  // Section 5: Competition
  competitors: string;

  // Section 6: Desired Perception
  desiredTone: string;
  desiredWorld: string;
  hospitalAsPerson: string;
  hospitalAsPersonOther?: string;
  adObjectives: string[];
  adObjectiveDetails: { [key: string]: string };
  adImportantMessages: string[];
  adMessageDetails: { [key: string]: string };
  dialogueLanguage: string;

  facilityListLink?: string;
  fullTranscript: string;
}

export interface TranscribedClip {
  id: string;
  name: string; // This will be the AI-generated summary
  url: string;
  blob: Blob;
  transcript: string;
  transcriptionStatus: 'pending' | 'transcribing' | 'done' | 'failed';
}

export type FormSuggestions = { [key in keyof Omit<NewFormData, 'demographics' | 'psychographics' | 'pricingVsComp' | 'adObjectives' | 'adFocus' | 'notable' | 'consumerDemographics' | 'desiredImageryAttributes'>]?: string } & {
  'notable.Look'?: string;
  'notable.Feel'?: string;
  'notable.Smell'?: string;
  'notable.Taste'?: string;
  'consumerDemographics.age'?: string | string[];
  'consumerDemographics.gender'?: string;
  'consumerDemographics.income'?: string | string[];
  'consumerDemographics.geography'?: string | string[];
  'demographics.age'?: string | string[];
  'demographics.gender'?: string;
  'psychographics'?: string | string[];
  'adObjectives'?: string | string[];
  'adFocus'?: string | string[];
  'desiredImageryTone'?: string;
  'desiredImageryWorld'?: string;
  'consumerViewPersona'?: string;
};

export type IndustrialFormSuggestions = {
  [key in keyof Omit<IndustrialFormData,
    'consumerAge' |
    'consumerGender' |
    'consumerIncome' |
    'consumerGeography' |
    'psychographicOrientation' |
    'customerInfluencerType' |
    'desiredImageryAttributes' |
    'adObjectives' |
    'adFocus' |
    'adObjectiveDetails' |
    'adFocusDetails'
  >]?: string
} & {
  'consumerAge'?: string | string[];
  'consumerGender'?: string;
  'consumerIncome'?: string | string[];
  'consumerGeography'?: string | string[];
  'psychographicOrientation'?: string | string[];
  'customerInfluencerType'?: string;
  'adObjectives'?: string | string[];
  'adFocus'?: string | string[];
  'desiredImageryTone'?: string;
  'desiredImageryWorld'?: string;
  'brandAsPerson'?: string;
  'desiredImageryAttributes'?: string | string[];
  'adObjectiveDetails'?: { [key: string]: string };
  'adFocusDetails'?: { [key: string]: string };
};

export type LifestyleFormSuggestions = {
  [key in keyof Omit<LifestyleFormData, 'consumerAge' | 'customerAge' | 'shoppingCompany' | 'desiredAttributes' | 'adObjectives' | 'adImportantMessages'>]?: string
} & {
  'consumerAge'?: string | string[];
  'customerAge'?: string | string[];
  'shoppingCompany'?: string | string[];
  'desiredAttributes'?: string | string[];
  'adObjectives'?: string | string[];
  'adImportantMessages'?: string | string[];
};

export type RetailFormSuggestions = {
  [key in keyof Omit<RetailFormData, 'primaryCategories' | 'shopperAge' | 'shopperLifestyle' | 'shoppingOccasion' | 'adObjectives' | 'adImportantMessages'>]?: string
} & {
  'primaryCategories'?: string | string[];
  'shopperAge'?: string | string[];
  'shopperLifestyle'?: string | string[];
  'shoppingOccasion'?: string | string[];
  'adObjectives'?: string | string[];
  'adImportantMessages'?: string | string[];
};

export type HealthcareFormSuggestions = {
  [key in keyof Omit<HealthcareFormData, 'patientAge' | 'patientIncome' | 'patientOrigin' | 'patientGeography' | 'treatments' | 'decisionMakerLifestyle' | 'companions' | 'adObjectives' | 'adImportantMessages'>]?: string
} & {
  'patientAge'?: string | string[];
  'patientIncome'?: string | string[];
  'patientOrigin'?: string | string[];
  'patientGeography'?: string | string[];
  'treatments'?: string | string[];
  'decisionMakerLifestyle'?: string | string[];
  'companions'?: string | string[];
  'adObjectives'?: string | string[];
  'adImportantMessages'?: string | string[];
};


export interface UploadedImage {
  fileName: string;
  mimeType: string;
  data: string; // base64 string
}

export interface AudioNote {
  fileName: string;
  mimeType: string;
  data: string; // base64 string
}

export enum AdFramework {
  CBBE = 'cbbe',
  JTBD = 'jtbd',
}

export interface Suggestion {
  id: number;
  text: string;
  status: 'pending' | 'accepted' | 'ignored';
}

export interface BrandDescriptionResponse {
  brand: string;
  positioning: string | {
    [key: string]: string;
    english_positioning: string;
  };
  engine_assessment: {
    [key: string]: string;
  } | string;
}

export interface PastSubmission {
  executionId: string;
  sessionId: string;
  brandName: string;
  snippet: string;
  timestamp: string;
  salesperson?: string;
  region?: string;
  category?: 'fmcg' | 'industrial' | 'lifestyle' | 'retail' | 'healthcare';
  formData?: NewFormData | IndustrialFormData | LifestyleFormData | RetailFormData | HealthcareFormData;
  brandDescriptionResponse?: BrandDescriptionResponse | null;
  /** Brand positioning row of a repeat campaign (action generate_description_repeat_client). */
  isRepeat?: boolean;
}
