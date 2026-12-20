import { db } from '../../platform/db/db';

const CITY_COLUMNS = ['id', 'name', 'name_hi', 'state', 'lat', 'lng', 'population'] as const;

/** Names (either script) that start with the term come first, then names that contain it; bigger cities win ties. */
export function search(term: string | undefined, limit: number) {
  let query = db.selectFrom('cities').select(CITY_COLUMNS);
  if (term) {
    // `searchTerm` has already stripped % and _, so the term is matched literally. The trigram indexes serve the contains match.
    const starts = `${term}%`;
    const contains = `%${term}%`;
    query = query
      .where(eb => eb.or([eb('name', 'ilike', contains), eb('name_hi', 'ilike', contains)]))
      .orderBy(eb => eb.case().when(eb.or([eb('name', 'ilike', starts), eb('name_hi', 'ilike', starts)])).then(0).else(1).end());
  }
  return query.orderBy('population', 'desc').orderBy('name').limit(limit).execute();
}

/** The most populous city with this name (either script); several states can share a name. Undefined when we do not know it. */
export function locateCity(raw: string) {
  const name = raw.trim();
  return db
    .selectFrom('cities')
    .select(CITY_COLUMNS)
    .where(eb => eb.or([eb(eb.fn('lower', ['name']), '=', name.toLowerCase()), eb('name_hi', '=', name)]))
    .orderBy('population', 'desc')
    .executeTakeFirst();
}
