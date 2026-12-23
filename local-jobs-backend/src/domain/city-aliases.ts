/**
 * Cities people know by more than one name. The first name of each group is the one pages show and link to; a search
 * or a page for any of the names finds jobs posted under every one of them (a job in "Bangalore" is a Bengaluru job).
 */
const ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['Bengaluru', 'Bangalore'],
  ['Gurugram', 'Gurgaon'],
  ['Mumbai', 'Bombay'],
  ['Kolkata', 'Calcutta'],
  ['Chennai', 'Madras'],
  ['Prayagraj', 'Allahabad'],
  ['Thiruvananthapuram', 'Trivandrum'],
  ['Kochi', 'Cochin'],
  ['Vadodara', 'Baroda'],
  ['Puducherry', 'Pondicherry'],
  ['Varanasi', 'Banaras', 'Benares'],
  ['Mysuru', 'Mysore'],
  ['Mangaluru', 'Mangalore'],
  ['Belagavi', 'Belgaum'],
  ['Delhi', 'New Delhi'],
];

/** Lower-case ASCII words joined by "-" ("Navi Mumbai" → "navi-mumbai"). Accents are dropped; other scripts give ''. */
export const slugify = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const GROUP_BY_SLUG = new Map(ALIAS_GROUPS.flatMap(group => group.map(name => [slugify(name), group] as const)));

/** The names a city goes by, the canonical one first, when it has aliases (a name or a slug works). */
export const cityAliasGroup = (city: string): readonly string[] | undefined => GROUP_BY_SLUG.get(slugify(city));

/** Every name to match jobs against for a city: its alias group, or the name itself. */
export const cityNames = (city: string): readonly string[] => cityAliasGroup(city) ?? [city];
