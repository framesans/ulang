// Defines supported languages, import limits, and study scheduling defaults.
export const LANGUAGES = Object.freeze({ de: 'German', en: 'English', id: 'Indonesian' });
export const DEFAULT_SOURCE_LANG = 'de';
export const DEFAULT_TARGET_LANG = 'en';
export const DEFAULT_COUNT = 20;
export const MAX_COUNT = 30;
export const DEFAULT_LEVEL = 'A2';
export const LEVELS = Object.freeze(['A1', 'A2', 'B1', 'B2', 'C1']);
export const MAX_TEXT_CHARS = 8000;
export const GENERATE_RATE_LIMIT_PER_HOUR = 20;
export const MAX_BULK_CARDS = 50;
export const CARD_FIELD_LIMITS = Object.freeze({
  front: 100, back: 100, example: 300, example_translation: 300, note: 150,
});

export const NEW_CARDS_PER_DAY = 10;
export const AGAIN_DELAY_MINUTES = 10;
export const MAX_INTERVAL_DAYS = 365;
export const STARTING_EASE = 2.5;
export const MIN_EASE = 1.3;

export const publicConfig = {
  languages: LANGUAGES,
  defaultSourceLang: DEFAULT_SOURCE_LANG,
  defaultTargetLang: DEFAULT_TARGET_LANG,
  defaultCount: DEFAULT_COUNT,
  maxCount: MAX_COUNT,
  defaultLevel: DEFAULT_LEVEL,
  levels: LEVELS,
  maxTextChars: MAX_TEXT_CHARS,
  generateRateLimitPerHour: GENERATE_RATE_LIMIT_PER_HOUR,
  maxBulkCards: MAX_BULK_CARDS,
  cardFieldLimits: CARD_FIELD_LIMITS,
};

// AI budgets count each upstream call, including top-up and optional verification.
export const GENERATION_LIMITS=Object.freeze({
  topicChars:300,contextChars:800,candidates:36,deckCards:10000,pageSize:1000,
  outputTokens:8000,inputBytes:65536,responseBytes:524288,
  requestMs:25000,operationMs:85000,retentionDays:30,operationsPerHour:50,concurrentPerOwner:1,savesPerHour:100,
});
export const VOCABULARY_TYPES=Object.freeze(['mixed','noun','verb','adjective','phrase']);
Object.assign(publicConfig,{maxTopicChars:GENERATION_LIMITS.topicChars,maxContextChars:GENERATION_LIMITS.contextChars,vocabularyTypes:VOCABULARY_TYPES});
