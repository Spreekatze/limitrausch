import type { LabelOptions } from '@limitrausch/contracts';
import { describe, expect, it } from 'vitest';
import { ref } from 'vue';
import { createLocalizedSearchFields, filterOptions, type SearchOption } from '../searchOptions';

const localizedContent = {
  labels: { de: 'Krieger', en: 'Warrior' },
  aliases: { de: ['KRG'], en: ['WAR'] },
} satisfies LabelOptions;

const searchOptions: SearchOption[] = [
  { value: 1, label: 'Krieger', aliases: ['Warrior', 'KRG'] },
  { value: 2, label: 'Heiler', aliases: ['Healer'] },
  { value: 'tank', label: 'Tank' },
];

describe('createLocalizedSearchFields', () => {
  it.each([
    ['de', 'Krieger'],
    ['de-DE', 'Krieger'],
    ['en', 'Warrior'],
    ['en-US', 'Warrior'],
    ['fr', 'Warrior'],
  ])('selects the correct primary label for locale %s', (locale, expectedLabel) => {
    expect(
      createLocalizedSearchFields(localizedContent.labels, locale, localizedContent.aliases).label,
    ).toBe(expectedLabel);
  });

  it('includes both contract labels and aliases in a stable order', () => {
    expect(
      createLocalizedSearchFields(localizedContent.labels, 'de', localizedContent.aliases),
    ).toEqual({
      label: 'Krieger',
      aliases: ['Krieger', 'Warrior', 'KRG', 'WAR'],
    });
  });

  it('uses only both labels as searchable aliases when aliases are omitted', () => {
    expect(createLocalizedSearchFields(localizedContent.labels, 'en')).toEqual({
      label: 'Warrior',
      aliases: ['Krieger', 'Warrior'],
    });
  });

  it('handles empty localized alias lists without adding undefined entries', () => {
    const content = {
      labels: { de: 'Tank', en: 'Tank' },
      aliases: { de: [], en: [] },
    } satisfies LabelOptions;

    expect(createLocalizedSearchFields(content.labels, 'de', content.aliases)).toEqual({
      label: 'Tank',
      aliases: ['Tank', 'Tank'],
    });
  });
});

describe('filterOptions', () => {
  it.each([
    ['  kRiE ', [1]],
    ['wArRiOr', [1]],
    ['KRG', [1]],
    [' HEALER ', [2]],
    ['not found', []],
  ])('matches labels and aliases for search %j', (input, expectedValues) => {
    const filtered = ref(searchOptions);
    const update = (callback: () => void) => callback();

    filterOptions(input, update, searchOptions, filtered);

    expect(filtered.value.map(({ value }) => value)).toEqual(expectedValues);
  });

  it.each(['', '   '])('returns every option for blank search %j', (input) => {
    const filtered = ref<SearchOption[]>([]);
    const update = (callback: () => void) => callback();

    filterOptions(input, update, searchOptions, filtered);

    expect(filtered.value).toEqual(searchOptions);
  });

  it('returns no matches for an empty option list', () => {
    const filtered = ref<SearchOption[]>(searchOptions);
    const update = (callback: () => void) => callback();

    filterOptions('Krieger', update, [], filtered);

    expect(filtered.value).toEqual([]);
  });

  it('runs filtering inside the supplied update callback exactly once', () => {
    const filtered = ref<SearchOption[]>([]);
    let updateCallback: (() => void) | undefined;
    let updateCalls = 0;
    const update = (callback: () => void) => {
      updateCalls += 1;
      updateCallback = callback;
    };

    filterOptions('Tank', update, searchOptions, filtered);

    expect(updateCalls).toBe(1);
    expect(filtered.value).toEqual([]);

    updateCallback?.();

    expect(filtered.value).toEqual([searchOptions[2]]);
  });

  it('does not mutate the source options or their order', () => {
    const source = structuredClone(searchOptions);
    const original = structuredClone(source);
    const filtered = ref<SearchOption[]>([]);
    const update = (callback: () => void) => callback();

    filterOptions('e', update, source, filtered);

    expect(source).toEqual(original);
    expect(filtered.value).toEqual([original[0], original[1]]);
  });
});
