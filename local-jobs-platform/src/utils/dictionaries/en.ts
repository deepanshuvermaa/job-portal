import type { Translation } from '../../types';

const fragments = import.meta.glob<Translation>('../../**/strings*.en.ts', { eager: true, import: 'default' });

/** Every `strings*.en.ts` merged; namespaces are unique per file (checked in translations.test.ts). */
export default Object.assign({}, ...Object.values(fragments)) as Translation;
