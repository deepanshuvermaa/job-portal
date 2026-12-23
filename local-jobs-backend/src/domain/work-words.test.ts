import { describe, expect, it } from 'vitest';
import { workTypesIn } from './work-words';

describe('workTypesIn', () => {
  it.each([
    ['ड्राइवर की नौकरी चाहिए', ['driver']],
    ['Delivery Boy job', ['delivery']],
    ['chowkidar', ['security']],
    ['रसोइया', ['cook']],
    ['night guard', ['security']],
    ['सफाई का काम', ['cleaner']],
    ['cook or waiter', ['cook', 'waiter']],
  ])('finds the work in %j', (query, types) => {
    expect(workTypesIn(query)).toEqual(types);
  });

  it('matches whole words only, so a longer word is not mistaken for a trade', () => {
    expect(workTypesIn('cookies')).toEqual([]);
    expect(workTypesIn('guardian')).toEqual([]);
  });

  it('finds nothing in a search that names no kind of work', () => {
    expect(workTypesIn('pune')).toEqual([]);
    expect(workTypesIn('')).toEqual([]);
  });
});
