// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface (German says "du", Spanish "usted"), and the formatting of heights
// and times. Times are shown in the timezone of Gladys (TZ, injected by the
// supervisor), whatever the timezone of the place.
// -----------------------------------------------------------------------------

export const FEET_PER_METRE = 3.28084;

const LOCALES = { en: 'en-US', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };
const localeOf = (language) => LOCALES[language] ?? LOCALES.en;
// "5:39 PM" in English, "07:13" elsewhere.
const hourOf = (language) => (localeOf(language) === LOCALES.en ? 'numeric' : '2-digit');

export const TIDE_NAMES = {
  en: { H: 'High tide', L: 'Low tide' },
  fr: { H: 'Pleine mer', L: 'Basse mer' },
  de: { H: 'Hochwasser', L: 'Niedrigwasser' },
  es: { H: 'Pleamar', L: 'Bajamar' },
};

export const TREND_NAMES = {
  en: { rising: 'Rising', falling: 'Falling' },
  fr: { rising: 'Montante', falling: 'Descendante' },
  de: { rising: 'Steigend', falling: 'Fallend' },
  es: { rising: 'Subiendo', falling: 'Bajando' },
};

// Sentences; `{name}` placeholders are filled by fill().
export const SENTENCES = {
  en: {
    deviceName: 'Tide {place}',
    tideAt: '{tide} at {time} ({height})',
    tideIn: '{tide} in {minutes} min at {place}: {time}, {height}',
    tideNow: '{tide} now at {place}: {height}',
    aboveIn: 'The water reaches {level} in {minutes} min at {place}, {time}',
    aboveNow: 'The water reaches {level} now at {place}',
    belowIn: 'The water drops below {level} in {minutes} min at {place}, {time}',
    belowNow: 'The water drops below {level} now at {place}',
  },
  fr: {
    deviceName: 'Marée {place}',
    tideAt: '{tide} à {time} ({height})',
    tideIn: '{tide} dans {minutes} min à {place} : {time}, {height}',
    tideNow: '{tide} maintenant à {place} : {height}',
    aboveIn: "L'eau atteint {level} dans {minutes} min à {place}, {time}",
    aboveNow: "L'eau atteint {level} maintenant à {place}",
    belowIn: "L'eau passe sous {level} dans {minutes} min à {place}, {time}",
    belowNow: "L'eau passe sous {level} maintenant à {place}",
  },
  de: {
    deviceName: 'Gezeiten {place}',
    tideAt: '{tide} um {time} ({height})',
    tideIn: '{tide} in {minutes} Min. in {place}: {time}, {height}',
    tideNow: '{tide} jetzt in {place}: {height}',
    aboveIn: 'Das Wasser erreicht {level} in {minutes} Min. in {place}, {time}',
    aboveNow: 'Das Wasser erreicht {level} jetzt in {place}',
    belowIn: 'Das Wasser fällt unter {level} in {minutes} Min. in {place}, {time}',
    belowNow: 'Das Wasser fällt unter {level} jetzt in {place}',
  },
  es: {
    deviceName: 'Marea {place}',
    tideAt: '{tide} a las {time} ({height})',
    tideIn: '{tide} dentro de {minutes} min en {place}: {time}, {height}',
    tideNow: '{tide} ahora en {place}: {height}',
    aboveIn: 'El agua alcanza {level} dentro de {minutes} min en {place}, {time}',
    aboveNow: 'El agua alcanza {level} ahora en {place}',
    belowIn: 'El agua baja de {level} dentro de {minutes} min en {place}, {time}',
    belowNow: 'El agua baja de {level} ahora en {place}',
  },
};

// Connection status shown on the Configuration screen.
export const STATUS = {
  en: {
    initFailed: 'Initialization failed, check the integration logs.',
    noKey: 'Enter your WorldTides API key in the configuration.',
    badKey: 'WorldTides refuses the API key: check it in the configuration.',
    noCredits: 'Your WorldTides account has no credits left: the tides are no longer updated.',
    unreachable: 'WorldTides does not answer: the tides will be updated when it is back.',
    unreadable: 'Unreadable place: {names}. Write "name: latitude, longitude".',
    noPlace: 'No place: enter one in the configuration, or give your house a location in Gladys.',
  },
  fr: {
    initFailed: "L'initialisation a échoué, consultez les journaux de l'intégration.",
    noKey: 'Saisissez votre clé d’API WorldTides dans la configuration.',
    badKey: 'WorldTides refuse la clé d’API : vérifiez-la dans la configuration.',
    noCredits:
      "Votre compte WorldTides n'a plus de crédits : les marées ne sont plus mises à jour.",
    unreachable: 'WorldTides ne répond pas : les marées seront mises à jour à son retour.',
    unreadable: 'Lieu illisible : {names}. Écrivez « nom : latitude, longitude ».',
    noPlace:
      'Aucun lieu : saisissez-en un dans la configuration, ou donnez une position à votre maison dans Gladys.',
  },
  de: {
    initFailed:
      'Die Initialisierung ist fehlgeschlagen, sieh dir die Protokolle der Integration an.',
    noKey: 'Gib deinen WorldTides-API-Schlüssel in der Konfiguration ein.',
    badKey: 'WorldTides lehnt den API-Schlüssel ab: Prüfe ihn in der Konfiguration.',
    noCredits:
      'Dein WorldTides-Konto hat kein Guthaben mehr: Die Gezeiten werden nicht mehr aktualisiert.',
    unreachable:
      'WorldTides antwortet nicht: Die Gezeiten werden aktualisiert, sobald es wieder da ist.',
    unreadable: 'Unlesbarer Ort: {names}. Schreibe „Name: Breitengrad, Längengrad“.',
    noPlace:
      'Kein Ort: Gib einen in der Konfiguration ein oder gib deinem Haus in Gladys einen Standort.',
  },
  es: {
    initFailed: 'La inicialización ha fallado, consulte los registros de la integración.',
    noKey: 'Introduzca su clave de API de WorldTides en la configuración.',
    badKey: 'WorldTides rechaza la clave de API: compruébela en la configuración.',
    noCredits: 'Su cuenta de WorldTides no tiene créditos: las mareas ya no se actualizan.',
    unreachable: 'WorldTides no responde: las mareas se actualizarán cuando vuelva.',
    unreadable: 'Lugar ilegible: {names}. Escriba «nombre: latitud, longitud».',
    noPlace:
      'Ningún lugar: introduzca uno en la configuración o dé una ubicación a su casa en Gladys.',
  },
};

// Answers of the "Check the key" action. `ok` and `expires` are joined.
export const ACCOUNT = {
  en: {
    ok: 'Key valid: {available} credits left. Your {places} place(s) use about {monthly} a month.',
    expires: 'Credits of the plan valid until {date}.',
    noKey: 'Enter your WorldTides API key in the configuration and save it first.',
    badKey: 'WorldTides refuses this API key: copy it again from your WorldTides account.',
    rateLimited: 'WorldTides allows one check an hour: try again in {minutes} min.',
    unreachable: 'WorldTides does not answer: try again in a few minutes.',
  },
  fr: {
    ok: 'Clé valide : {available} crédits restants. Vos {places} lieu(x) en utilisent environ {monthly} par mois.',
    expires: 'Crédits de la formule valables jusqu’au {date}.',
    noKey: 'Saisissez d’abord votre clé d’API WorldTides dans la configuration et enregistrez.',
    badKey: 'WorldTides refuse cette clé d’API : recopiez-la depuis votre compte WorldTides.',
    rateLimited: 'WorldTides permet une vérification par heure : réessayez dans {minutes} min.',
    unreachable: 'WorldTides ne répond pas : réessayez dans quelques minutes.',
  },
  de: {
    ok: 'Schlüssel gültig: {available} Credits übrig. Deine {places} Ort(e) brauchen etwa {monthly} im Monat.',
    expires: 'Credits des Tarifs gültig bis {date}.',
    noKey: 'Gib zuerst deinen WorldTides-API-Schlüssel in der Konfiguration ein und speichere.',
    badKey: 'WorldTides lehnt diesen API-Schlüssel ab: Kopiere ihn erneut aus deinem Konto.',
    rateLimited:
      'WorldTides erlaubt eine Prüfung pro Stunde: Versuche es in {minutes} Min. erneut.',
    unreachable: 'WorldTides antwortet nicht: Versuche es in ein paar Minuten erneut.',
  },
  es: {
    ok: 'Clave válida: quedan {available} créditos. Sus {places} lugar(es) usan unos {monthly} al mes.',
    expires: 'Créditos del plan válidos hasta el {date}.',
    noKey: 'Introduzca primero su clave de API de WorldTides en la configuración y guarde.',
    badKey: 'WorldTides rechaza esta clave de API: cópiela de nuevo desde su cuenta de WorldTides.',
    rateLimited:
      'WorldTides permite una comprobación por hora: inténtelo de nuevo en {minutes} min.',
    unreachable: 'WorldTides no responde: inténtelo de nuevo en unos minutos.',
  },
};

// Failures of the scene action.
export const ERRORS = {
  en: {
    notFollowed: 'This place is not followed by the WorldTides integration.',
    noPrediction: 'No tide prediction known yet for {place}.',
  },
  fr: {
    notFollowed: "Ce lieu n'est pas suivi par l'intégration WorldTides.",
    noPrediction: 'Aucune prédiction de marée connue pour {place} pour le moment.',
  },
  de: {
    notFollowed: 'Dieser Ort wird von der Integration WorldTides nicht verfolgt.',
    noPrediction: 'Noch keine Gezeitenvorhersage für {place} bekannt.',
  },
  es: {
    notFollowed: 'La integración WorldTides no sigue este lugar.',
    noPrediction: 'Aún no se conoce ninguna predicción de marea para {place}.',
  },
};

/**
 * A failed action: Gladys shows the thrown message in red, in the language of
 * the user, so the message is the multi-language object.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

const pick = (table, language) => table[language] ?? table.en;

/** Fills the `{name}` placeholders of a text. */
export const fill = (text, values = {}) =>
  text.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));

/**
 * One entry of a table, in every language: `{ en, fr, de, es }`. `values` is
 * an object, or a function of the language (numbers formatted per language).
 */
export const render = (table, key, values) =>
  Object.fromEntries(
    Object.entries(table).map(([language, texts]) => [
      language,
      fill(texts[key], typeof values === 'function' ? values(language) : values),
    ]),
  );

/** A sentence in one language. */
export const sentence = (key, language, values) => fill(pick(SENTENCES, language)[key], values);

// Intl formatters are costly native objects: one per language and style,
// reused (creating them every minute grew the memory of the container).
const formatters = new Map();
const formatter = (kind, language, options) => {
  const key = `${kind}:${language}:${JSON.stringify(options)}`;
  if (!formatters.has(key)) {
    const Format = kind === 'number' ? Intl.NumberFormat : Intl.DateTimeFormat;
    formatters.set(key, new Format(localeOf(language), options));
  }
  return formatters.get(key);
};

export const formatNumber = (value, language, digits = 2) =>
  formatter('number', language, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);

/** Metres -> metres or feet, 2 decimals. */
export const toUnit = (metres, imperial) =>
  Math.round((imperial ? metres * FEET_PER_METRE : metres) * 100) / 100;

/** Metres or feet -> metres. */
export const fromUnit = (value, imperial) => (imperial ? value / FEET_PER_METRE : value);

export const heightUnit = (imperial) => (imperial ? 'ft' : 'm');

/** "1.80 m", "5.91 ft", "1,80 m". */
export const formatHeight = (metres, language, imperial) =>
  `${formatNumber(toUnit(metres, imperial), language)} ${heightUnit(imperial)}`;

/** "5:39 PM", "17:39". */
export const formatTime = (at, language) =>
  formatter('date', language, { hour: hourOf(language), minute: '2-digit' }).format(new Date(at));

/** "Sat 5:39 PM", "sam. 17:39". */
export const formatDayTime = (at, language) =>
  formatter('date', language, {
    weekday: 'short',
    hour: hourOf(language),
    minute: '2-digit',
  }).format(new Date(at));

/** "High tide at 5:39 PM (1.80 m)". */
export function tideSentence(tide, language, imperial) {
  if (!tide) {
    return null;
  }
  return sentence('tideAt', language, {
    tide: pick(TIDE_NAMES, language)[tide.type],
    time: formatTime(tide.at, language),
    height: formatHeight(tide.height, language, imperial),
  });
}

export const tideName = (type, language) => pick(TIDE_NAMES, language)[type];
export const trendName = (trend, language) => pick(TREND_NAMES, language)[trend];
