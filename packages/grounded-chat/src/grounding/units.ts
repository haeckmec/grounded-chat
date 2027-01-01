/**
 * The units a figure can carry. Units of one `kind` with a `factor` convert exactly (45 ml is 4.5 cl,
 * 90 minutes are 1.5 hours); a unit without one only ever equals itself, because its conversion rounds.
 */
export interface UnitDefinition {
  /** The canonical name, such as `ml` or `EUR`. */
  id: string;
  family: UnitFamily;
  /** Units of the same kind convert into each other by `factor`. */
  kind: string;
  factor?: number;
  /** How the unit is written, in any language; matched without case unless it is a code. */
  words: string[];
  /** Written before the number ("€45", "EUR 45"). */
  prefix?: string[];
}

/** The groups of units a reader can switch on. */
export type UnitFamily = 'money' | 'volume' | 'mass' | 'length' | 'time' | 'percent' | 'temperature' | 'data' | 'area' | 'energy' | 'power' | 'count';

const money = (id: string, words: string[] = [], symbols: string[] = []): UnitDefinition => ({
  id, family: 'money', kind: `money:${id}`, factor: 1, words: [id, ...symbols, ...words], prefix: [id, ...symbols],
});
const unit = (family: UnitFamily, kind: string, id: string, factor: number | undefined, words: string[]): UnitDefinition => ({
  id, family, kind, ...(factor === undefined ? {} : { factor }), words: [id, ...words],
});

/** Every unit the reader knows without configuration. */
export const UNITS: readonly UnitDefinition[] = [
  money('EUR', ['euros', 'euro', 'ユーロ'], ['€']),
  money('USD', ['dollars', 'dollar', 'bucks', 'us dollars', 'us-dollar', 'ドル'], ['us$', '$']),
  money('GBP', ['pounds sterling', 'pounds', 'pound', 'quid'], ['£']),
  money('CHF', ['swiss francs', 'swiss franc', 'francs suisses', 'franc suisse', 'schweizer franken', 'franken', 'francs', 'franc', 'fr.', 'sfr']),
  money('JPY', ['yen', '円'], ['¥']),
  money('CAD', ['canadian dollars'], ['ca$', 'c$']), money('AUD', ['australian dollars'], ['a$', 'au$']), money('NZD', [], ['nz$']),
  money('SGD', [], ['s$']), money('HKD', [], ['hk$']), money('INR', ['rupees'], ['₹']), money('CNY', ['yuan', 'rmb']),
  money('SEK'), money('NOK'), money('DKK'), money('PLN', ['zł', 'zloty']), money('CZK', ['kč']), money('HUF'), money('TRY', ['lira', 'liras'], ['₺']),
  money('RUB', ['roubles', 'rouble', 'rubles', 'ruble', 'rubel'], ['₽']), money('THB', ['baht'], ['฿']), money('SAR', ['riyals', 'riyal']), money('UAH', ['hryvnia'], ['₴']), money('PHP', [], ['₱']), money('IDR', ['rupiah']), money('VND', ['dong'], ['₫']),
  // Names several currencies share; `SHARED_NAMES` says which ones they can mean.
  { ...money('crown', ['crowns', 'kronor', 'kronen', 'kroner', 'krona', 'krone', 'couronnes', 'couronne']), prefix: [] }, { ...money('peso', ['pesos']), prefix: [] },
  money('BRL', ['reais'], ['r$']), money('MXN'), money('ZAR'), money('AED'), money('KRW', ['won'], ['₩']), money('ILS', [], ['₪']),
  unit('money', 'money:cent', 'cent', undefined, ['cents', '¢', 'centimes', 'centime', 'pence']),
  unit('volume', 'volume', 'ml', 1, ['millilitres', 'millilitre', 'milliliters', 'milliliter', 'mls']),
  unit('volume', 'volume', 'cl', 10, ['centilitres', 'centilitre', 'centiliters', 'centiliter', 'zentiliter']),
  unit('volume', 'volume', 'dl', 100, ['décilitres', 'décilitre', 'decilitres', 'deziliter']),
  unit('volume', 'volume', 'l', 1000, ['litres', 'litre', 'liters', 'liter', 'ltr']),
  unit('volume', 'oz', 'oz', undefined, ['fluid ounces', 'fluid ounce', 'fl. oz', 'fl oz', 'fl.oz', 'ounces', 'ounce', 'onces', 'once', 'unzen', 'unze']),
  unit('volume', 'dash', 'dash', undefined, ['dashes', 'traits', 'trait', 'spritzer']),
  unit('volume', 'drop', 'drop', undefined, ['drops', 'gouttes', 'goutte', 'tropfen']),
  unit('volume', 'barspoon', 'barspoon', undefined, ['barspoons', 'bsp']),
  unit('volume', 'tsp', 'tsp', undefined, ['tsps', 'teaspoons', 'teaspoon', 'cuillères à café', 'cuillère à café', 'c. à c.', 'teelöffel', 'tl']),
  unit('volume', 'tbsp', 'tbsp', undefined, ['tbsps', 'tablespoons', 'tablespoon', 'cuillères à soupe', 'cuillère à soupe', 'c. à s.', 'esslöffel', 'el']),
  unit('volume', 'cup', 'cup', undefined, ['cups', 'tasses', 'tasse', 'tassen']),
  unit('volume', 'part', 'part', undefined, ['parts', 'teile', 'teil']),
  unit('volume', 'pint', 'pint', undefined, ['pints']), unit('volume', 'gallon', 'gallon', undefined, ['gallons']),
  unit('mass', 'mass', 'µg', 0.000_001, ['mcg', 'micrograms', 'microgram', 'microgrammes', 'mikrogramm']),
  unit('mass', 'mass', 'mg', 0.001, ['milligrams', 'milligram']),
  unit('mass', 'mass', 'g', 1, ['grams', 'gram', 'grammes', 'gramme', 'gramm', 'gr']),
  unit('mass', 'mass', 'kg', 1000, ['kilograms', 'kilogram', 'kilogrammes', 'kilogramme', 'kilogramm', 'kilos', 'kilo']),
  unit('mass', 'lb', 'lb', undefined, ['lbs']),
  unit('length', 'length', 'mm', 1, ['millimetres', 'millimeters', 'millimeter']),
  unit('length', 'length', 'cm', 10, ['centimetres', 'centimetre', 'centimeters', 'centimeter', 'centimètres', 'zentimeter']),
  unit('length', 'length', 'm', 1000, ['metres', 'metre', 'meters', 'meter', 'mètres', 'mètre']),
  unit('length', 'length', 'km', 1_000_000, ['kilometres', 'kilometre', 'kilometers', 'kilometer', 'kilomètres', 'kilomètre']),
  unit('length', 'mile', 'mile', undefined, ['miles']), unit('length', 'ft', 'ft', undefined, ['feet', 'foot']), unit('length', 'inch', 'inch', undefined, ['inches']),
  unit('area', 'area', 'cm²', 1, ['cm2', 'sq cm', 'square centimetres', 'square centimeters']),
  unit('area', 'area', 'm²', 10_000, ['m2', 'sqm', 'sq m', 'sq. m', 'qm', 'square metres', 'square metre', 'square meters', 'square meter', 'mètres carrés', 'mètre carré', 'quadratmeter', 'quadratmetern']),
  unit('area', 'area', 'hectare', 100_000_000, ['hectares', 'ha', 'hektar']),
  unit('area', 'area', 'km²', 10_000_000_000, ['km2', 'sq km', 'square kilometres', 'square kilometers', 'kilomètres carrés', 'quadratkilometer']),
  unit('area', 'sqft', 'sq ft', undefined, ['ft²', 'ft2', 'sqft', 'sq. ft', 'square feet', 'square foot', 'pieds carrés', 'quadratfuß']),
  unit('area', 'acre', 'acre', undefined, ['acres']),
  unit('volume', 'volume', 'm³', 1_000_000, ['m3', 'cubic metres', 'cubic meters', 'cubic metre', 'cubic meter', 'mètres cubes', 'mètre cube', 'kubikmeter']),
  unit('energy', 'joule', 'kJ', 1, ['kilojoules', 'kilojoule']), unit('energy', 'joule', 'MJ', 1000, ['megajoules']),
  unit('energy', 'kcal', 'kcal', undefined, ['calories', 'calorie', 'kilocalories', 'kalorien', 'cal', 'cals']),
  unit('energy', 'watthour', 'Wh', 1, ['watt-hours', 'watt hours']), unit('energy', 'watthour', 'kWh', 1000, ['kilowatt-hours', 'kilowatt hours', 'kilowattheures', 'kilowattstunden', 'kilowattstunde']),
  unit('energy', 'watthour', 'MWh', 1_000_000, ['megawatt-hours', 'megawatt hours', 'mégawattheures', 'megawattstunden']),
  unit('power', 'power', 'W', 1, ['watts', 'watt']), unit('power', 'power', 'kW', 1000, ['kilowatts', 'kilowatt']), unit('power', 'power', 'MW', 1_000_000, ['megawatts', 'megawatt']),
  unit('time', 'time', 'second', 1, ['seconds', 'secs', 'sec', 's', 'secondes', 'seconde', 'sekunden', 'sekunde', 'sek']),
  unit('time', 'time', 'minute', 60, ['minutes', 'mins', 'min', 'minuten']),
  unit('time', 'time', 'hour', 3600, ['hours', 'hrs', 'hr', 'h', 'heures', 'heure', 'stunden', 'stunde', 'std']),
  unit('time', 'time', 'day', 86_400, ['days', 'jours', 'jour', 'tage', 'tagen', 'tag']),
  unit('time', 'night', 'night', undefined, ['nights', 'nuits', 'nuit', 'nächte', 'nächten', 'nacht']),
  unit('time', 'time', 'week', 604_800, ['weeks', 'semaines', 'semaine', 'wochen', 'woche']),
  unit('time', 'months', 'month', 1, ['months', 'mois', 'monate', 'monaten', 'monat']),
  unit('time', 'months', 'year', 12, ['years', 'yrs', 'yr', 'ans', 'an', 'années', 'année', 'jahre', 'jahren', 'jahr']),
  unit('percent', 'percent', 'percent', undefined, ['%', 'per cent', 'pour cent', 'pourcent', 'prozent', 'pct']),
  unit('percent', 'point', 'percentage point', undefined, ['percentage points', 'points de pourcentage', 'prozentpunkte', 'pp']),
  unit('temperature', 'celsius', 'celsius', undefined, ['°c', '° c', 'degrees celsius', 'degrees c', 'degrés celsius', 'degrés', 'grad celsius', 'grad']),
  unit('temperature', 'fahrenheit', 'fahrenheit', undefined, ['°f', '° f', 'degrees fahrenheit', 'degrees f']),
  unit('data', 'data', 'KB', 1, ['kilobytes']), unit('data', 'data', 'MB', 1000, ['megabytes', 'mo']),
  unit('data', 'data', 'GB', 1_000_000, ['gigabytes', 'gigabyte', 'gigs', 'go']), unit('data', 'data', 'TB', 1_000_000_000, ['terabytes', 'terabyte', 'to']),
];

/** The currencies a shared name can mean. */
export const SHARED_NAMES: Readonly<Record<string, readonly string[]>> = { crown: ['SEK', 'NOK', 'DKK', 'CZK', 'ISK'], peso: ['MXN', 'PHP', 'ARS', 'CLP', 'COP'] };

/** What a figure is counted over: "a month", "pro Jahr", "par personne". */
export const PERIODS: Readonly<Record<string, { after: string[]; adjective: string[] }>> = {
  day: { after: ['per day', 'a day', 'each day', 'every day', 'by the day', 'par jour', 'pro tag', 'am tag', 'je tag', 'per night', 'a night', 'each night', 'every night', 'par nuit', 'la nuit', 'pro nacht', 'die nacht', 'je nacht'], adjective: ['daily', 'nightly', 'quotidien', 'quotidienne', 'täglich', 'tägliche'] },
  week: { after: ['per week', 'a week', 'each week', 'every week', 'par semaine', 'la semaine', 'pro woche', 'die woche', 'je woche'], adjective: ['weekly', 'hebdomadaire', 'wöchentlich', 'wöchentliche'] },
  month: { after: ['per month', 'a month', 'each month', 'every month', 'by the month', 'par mois', 'le mois', 'pro monat', 'im monat', 'den monat', 'je monat', 'mo', 'pm'], adjective: ['monthly', 'mensuel', 'mensuelle', 'mensuels', 'mensuelles', 'monatlich', 'monatliche', 'monatlichen', 'monatlicher'] },
  year: { after: ['per year', 'a year', 'each year', 'every year', 'by the year', 'per annum', 'par an', 'par année', "l'an", "l'année", 'pro jahr', 'das jahr', 'im jahr', 'je jahr', 'yr', 'p.a.'], adjective: ['yearly', 'annual', 'annually', 'annuel', 'annuelle', 'annuels', 'annuelles', 'jährlich', 'jährliche', 'jährlichen', 'jährlicher'] },
  hour: { after: ['per hour', 'an hour', 'each hour', 'every hour', "de l'heure", 'par heure', 'pro stunde', 'die stunde', 'je stunde'], adjective: ['hourly', 'stündlich'] },
  quarter: { after: ['per quarter', 'a quarter', 'each quarter', 'every quarter', 'every three months', 'every 3 months', 'par trimestre', 'pro quartal', 'im quartal', 'je quartal'], adjective: ['quarterly', 'trimestriel', 'trimestrielle', 'vierteljährlich'] },
  'half-year': { after: ['per half-year', 'per half year', 'every six months', 'every 6 months', 'twice a year', 'per semester', 'par semestre', 'pro halbjahr', 'je halbjahr', 'im halbjahr'], adjective: ['half-yearly', 'semi-annual', 'semi-annually', 'biannual', 'biannually', 'semestriel', 'semestrielle', 'halbjährlich'] },
  'two weeks': { after: ['per fortnight', 'a fortnight', 'every two weeks', 'every 2 weeks', 'every other week', 'alle zwei wochen'], adjective: ['fortnightly', 'bi-weekly', 'biweekly'] },
  'two months': { after: ['every two months', 'every 2 months', 'every other month', 'tous les deux mois', 'alle zwei monate'], adjective: ['bi-monthly', 'bimonthly', 'bimestriel', 'bimestrielle', 'zweimonatlich'] },
  person: { after: ['per person', 'a person', 'per head', 'each person', 'per guest', 'par personne', 'par tête', 'pro person', 'pro kopf', 'je person', 'per adult', 'par adulte', 'pro erwachsenem', 'pp'], adjective: [] },
  child: { after: ['per child', 'a child', 'each child', 'par enfant', 'pro kind', 'je kind'], adjective: [] },
};

/** The canonical period a fact or a pack names, such as `month` for "per month" or "monthly". */
export function periodId(name: string): string {
  const wanted = name.toLowerCase().trim().replace(/^(?:\/|per |a |an )\s*/, '');
  for (const [id, { after, adjective }] of Object.entries(PERIODS)) {
    if (id === wanted || adjective.includes(wanted) || after.some((phrase) => phrase === wanted || phrase.endsWith(` ${wanted}`))) return id;
  }
  return wanted;
}
