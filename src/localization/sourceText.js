import { messages as spanishMessages } from './catalogs/es-ES.js';
import { messages as frenchMessages } from './catalogs/fr-FR.js';
import { messages as germanMessages } from './catalogs/de-DE.js';
import { messages as portugueseMessages } from './catalogs/pt-BR.js';
import {
  createLocalizationRuntime,
  DEFAULT_LOCALE,
  interpolate,
  PSEUDO_LOCALE,
  pseudoLocalize,
} from './runtime.js';
import { installLocalizedDocumentBridge, localizationBridgeStats } from './domBridge.js';
import { IS_DEV } from '../core/devMode.js';
import { isBarkTranslationsReady } from './barks.js';
import { READINESS } from './catalogs/readiness.generated.js';
import {
  deferredArray,
  deferredCatalog,
  ensureBarkTranslationsLoaded,
  ensureEnglishCatalogLoaded,
  englishCatalogInventoryDigest,
  isEnglishCatalogReady,
  LOCALE_REVIEWED_GATE,
  localeReadiness,
  SHIPPED_LOCALES,
  translateMessage,
  warmTranslatedCatalog,
} from './pipeline.js';

// Source-text English needs neither the inventory nor its reverse index. Explicit locale
// preparation and the full keyed compatibility entry materialize the same cached catalog when
// needed; lightweight picker labels use the generated canonical coverage metadata.
const englishMessages = deferredCatalog(DEFAULT_LOCALE);

const LOCALE_TOKEN_RE = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*$/;
let keyByEnglishMessageMap = null;

function keyByEnglishMessage() {
  if (keyByEnglishMessageMap === null) {
    const map = new Map();
    for (const [key, entry] of Object.entries(englishMessages).sort(([a], [b]) => a.localeCompare(b))) {
      const message = typeof entry === 'string' ? entry : entry && entry.message;
      if (typeof message === 'string' && !map.has(message)) map.set(message, key);
    }
    keyByEnglishMessageMap = map;
  }
  return keyByEnglishMessageMap;
}

/**
 * STRUCT-LANGUAGES-HONEST: a player build offers only the languages it really
 * speaks — English plus every locale whose readiness entry is not a machine
 * preview. The developer list still shows all five with honest "(machine
 * preview)" labels (FB-107, measured by pipeline.js localeReadiness) plus the
 * layout pseudo-locale. When a locale passes LOCALE_REVIEWED_GATE its entry
 * stops reading preview and it joins the player list by itself, no code change.
 */
const MACHINE_PREVIEW_LABEL_SUFFIX = ' (machine preview)';

const LANGUAGE_ROW_DEFS = Object.freeze([
  Object.freeze({ id: 'es-ES', label: 'Español' }),
  Object.freeze({ id: 'fr-FR', label: 'Français' }),
  Object.freeze({ id: 'de-DE', label: 'Deutsch' }),
  Object.freeze({ id: 'pt-BR', label: 'Português (Brasil)' }),
]);

function localeIsPreview(readiness, localeId) {
  if (localeId === DEFAULT_LOCALE) return false;
  const entry = readiness && readiness.locales && readiness.locales[localeId];
  if (!entry) return true;
  if (typeof entry.preview === 'boolean') return entry.preview;
  return !(Number(entry.coverage) >= LOCALE_REVIEWED_GATE);
}

function honestLocaleLabel(readiness, localeId, label) {
  return localeIsPreview(readiness, localeId) ? `${label}${MACHINE_PREVIEW_LABEL_SUFFIX}` : label;
}

/** All five shipped rows, honestly labelled against the given readiness table. */
function allLanguageRowsFor(readiness) {
  return Object.freeze([
    Object.freeze({ id: DEFAULT_LOCALE, label: 'English' }),
    ...LANGUAGE_ROW_DEFS.map(({ id, label }) =>
      Object.freeze({ id, label: honestLocaleLabel(readiness, id, label) })),
  ]);
}

/** The rows a player is offered: English plus every non-preview locale. */
function playerLanguageRowsFor(readiness) {
  return Object.freeze(allLanguageRowsFor(readiness)
    .filter((row) => !localeIsPreview(readiness, row.id)));
}

const ALL_LANGUAGE_ROWS = deferredArray(() => allLanguageRowsFor(READINESS));

const PSEUDO_LANGUAGE_OPTION = Object.freeze({
  id: PSEUDO_LOCALE,
  label: 'Pseudo-locale (layout check)',
});

/**
 * Picker rows for a dev flag. Only a strict true adds the layout pseudo-locale
 * and shows every shipped language; any other value gets the player list —
 * English plus the locales whose readiness entry is not preview. A readiness
 * table may be passed (tests pin the gate with fixtures); the live table is
 * the generated one.
 */
export function languageOptionsFor(isDev, readiness = READINESS) {
  if (isDev !== true) {
    return readiness === READINESS
      ? deferredArray(() => playerLanguageRowsFor(READINESS))
      : playerLanguageRowsFor(readiness);
  }
  return readiness === READINESS
    ? deferredArray(() => Object.freeze([...ALL_LANGUAGE_ROWS, PSEUDO_LANGUAGE_OPTION]))
    : Object.freeze([...allLanguageRowsFor(readiness), PSEUDO_LANGUAGE_OPTION]);
}

/**
 * The locale to actually open with: the asked-for one when this process offers
 * it, otherwise English. A saved choice for a language the player list does
 * not offer yet stays saved in the profile untouched — it comes back by itself
 * the day that language passes the gate. A bare language tag ('de') counts as
 * offered when its full form is on the list.
 */
export function localeIfOffered(locale, options = LANGUAGE_OPTIONS) {
  if (!locale || typeof locale !== 'string') return DEFAULT_LOCALE;
  const rows = options || [];
  for (const row of rows) if (row && row.id === locale) return locale;
  const language = locale.split(/[-_]/)[0].toLowerCase();
  for (const row of rows) {
    if (row && row.id && row.id.split(/[-_]/)[0].toLowerCase() === language) return locale;
  }
  return DEFAULT_LOCALE;
}

/** The locales the Settings picker offers in this process. */
export const LANGUAGE_OPTIONS = languageOptionsFor(IS_DEV);

export { SHIPPED_LOCALES };

/** Measured reviewed coverage per locale (FB-107) — the data the labels are read from. */
export { localeReadiness };

// Every value here is a deferred proxy: the en-US merge and each stub's deferredCatalog.
export const CATALOGS = Object.freeze({
  [DEFAULT_LOCALE]: englishMessages,
  'es-ES': spanishMessages,
  es: spanishMessages,
  'fr-FR': frenchMessages,
  fr: frenchMessages,
  'de-DE': germanMessages,
  de: germanMessages,
  'pt-BR': portugueseMessages,
  pt: portugueseMessages,
});

/** Default route stays English. Any well-formed locale may be chosen via `?locale=` or Settings. */
export function resolveStartupLocale(search = '') {
  let requested = '';
  try { requested = new URLSearchParams(String(search || '')).get('locale') || ''; } catch (error) {}
  return LOCALE_TOKEN_RE.test(requested) ? requested : DEFAULT_LOCALE;
}

export const startupLocale = resolveStartupLocale(
  typeof window !== 'undefined' && window.location ? window.location.search : '',
);

export const gameLocalization = createLocalizationRuntime({
  locale: localeIfOffered(startupLocale),
  catalogs: CATALOGS,
});

/** Translate generated English inventory copy through the canonical runtime.
 * Unknown dynamic copy resolves through the same phrase/machine layer the shipped catalogs
 * use; en-US and the pseudo locale keep the deterministic source/pseudo path. */
export function localizeText(message, values = {}) {
  const source = String(message == null ? '' : message);
  if (gameLocalization.locale === DEFAULT_LOCALE) return interpolate(source, values);
  if (!isEnglishCatalogReady() || !isBarkTranslationsReady()) {
    const sourceFallback = gameLocalization.locale === PSEUDO_LOCALE ? pseudoLocalize(source) : source;
    return interpolate(sourceFallback, values);
  }
  const key = keyByEnglishMessage().get(source) || `runtime:${source}`;
  return gameLocalization.t(key, values, () => {
    const locale = gameLocalization.locale;
    if (locale === DEFAULT_LOCALE || locale === PSEUDO_LOCALE) return source;
    return translateMessage(locale, source, key);
  });
}

let bridgeActive = false;

function publishLocalizationApi() {
  if (typeof window === 'undefined') return;
  window.__SF_LOCALIZATION__ = Object.freeze({
    get locale() { return gameLocalization.locale; },
    locales: LANGUAGE_OPTIONS,
    setLocale: setGameLocale,
    stats: localizationBridgeStats,
  });
}

/** Write the locale onto <html> and keep the DOM bridge pointed at the live runtime. */
function applyDocumentLocale(locale) {
  if (typeof document === 'undefined' || !document.documentElement) return locale;
  document.documentElement.lang = locale;
  document.documentElement.dataset.locale = locale;
  // The bridge is observer-free until a non-English locale is chosen; after that it stays installed
  // so switching back to English can restore authored copy from the source it stored on first visit.
  if (locale !== DEFAULT_LOCALE || bridgeActive) {
    bridgeActive = installLocalizedDocumentBridge({ document, locale, translate: localizeText }) || bridgeActive;
  }
  publishLocalizationApi();
  return locale;
}

/** Switch the live locale and re-render every mounted screen without a reload. */
export function setGameLocale(next) {
  const locale = gameLocalization.setLocale(localeIfOffered(next));
  return applyDocumentLocale(locale);
}

/** Preparation populates catalogs only; the accepted UI/restore owner commits the locale. */
export async function ensureLocaleReady(locale = DEFAULT_LOCALE) {
  const offered = localeIfOffered(locale);
  if (!offered || offered === DEFAULT_LOCALE) return true;
  await ensureLocalizationReady();
  if (SHIPPED_LOCALES.includes(offered)) {
    while (!warmTranslatedCatalog(offered, 400)) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return true;
}

export function isLocaleReady(locale = DEFAULT_LOCALE) {
  return !locale || locale === DEFAULT_LOCALE || (isEnglishCatalogReady() && isBarkTranslationsReady());
}

/** The locale the runtime is currently rendering with. */
export function currentGameLocale() {
  return gameLocalization.locale;
}

if (typeof document !== 'undefined' && document.documentElement) {
  document.documentElement.lang = startupLocale;
  document.documentElement.dataset.locale = startupLocale;
  publishLocalizationApi();
}

let localizationReadyPromise = null;

/** Resolve once the English inventory and synchronous message lookup are ready. */
export function ensureLocalizationReady() {
  if (!localizationReadyPromise) {
    localizationReadyPromise = Promise.all([
      ensureEnglishCatalogLoaded(),
      ensureBarkTranslationsLoaded(),
    ]).then(async () => {
      if (englishCatalogInventoryDigest() !== READINESS.inventoryDigest) {
        throw new Error('Localization picker metadata does not match the loaded inventory');
      }
      keyByEnglishMessage();
      for (const locale of SHIPPED_LOCALES) localeReadiness(locale);
      void ALL_LANGUAGE_ROWS.length;
      const activeLocale = localeIfOffered(startupLocale);
      if (activeLocale !== DEFAULT_LOCALE) {
        while (!warmTranslatedCatalog(activeLocale, 400)) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } else {
        warmTranslatedCatalog(DEFAULT_LOCALE);
      }
      return true;
    }).catch((error) => {
      localizationReadyPromise = null;
      throw error;
    });
  }
  return localizationReadyPromise;
}

// The source-text entry never starts inventory work for English. The full keyed entry
// retains its import barrier, and boot/settings/Continue explicitly prepare non-English.

