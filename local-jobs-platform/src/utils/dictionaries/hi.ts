import type { Translation } from '../../types';

const fragments = import.meta.glob<Translation>('../../**/strings*.hi.ts', { eager: true, import: 'default' });

/** Every `strings*.hi.ts` merged; namespaces are unique per file (checked in translations.test.ts). */
export default Object.assign({}, ...Object.values(fragments)) as Translation;
