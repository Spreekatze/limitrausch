import { computed, effectScope, nextTick, ref } from 'vue';
import { describe, expect, it, onTestFinished } from 'vitest';
import { useSearchOptions } from '../useSearchOptions';
import type { SearchOption } from '@/utils/searchOptions';

const initialOptions: SearchOption[] = [
  { value: 'warrior', label: 'Warrior', aliases: ['Krieger'] },
  { value: 'healer', label: 'Healer' },
];

function createComposable(sourceOptions: SearchOption[] = initialOptions) {
  const options = ref(sourceOptions);
  const scope = effectScope();
  const state = scope.run(() => useSearchOptions(computed(() => options.value)));

  onTestFinished(() => scope.stop());

  if (!state) {
    scope.stop();
    throw new Error('Composable did not return a state');
  }

  return { options, scope, state };
}

describe('useSearchOptions', () => {
  it('initializes filtered options from the current source options', () => {
    const { state } = createComposable();

    expect(state.filteredOptions.value).toEqual(initialOptions);
  });

  it('exposes filtering for the current options', () => {
    const { state } = createComposable();

    state.filter('war', (callback: () => void) => callback());
    expect(state.filteredOptions.value.map(({ value }) => value)).toEqual(['warrior']);
  });

  it('replaces filtered options when the source options change', async () => {
    const { options, state } = createComposable();

    state.filter('war', (callback: () => void) => callback());
    expect(state.filteredOptions.value.map(({ value }) => value)).toEqual(['warrior']);

    const replacement: SearchOption[] = [{ value: 'tank', label: 'Tank', aliases: ['Defender'] }];
    options.value = replacement;
    await nextTick();

    expect(state.filteredOptions.value).toEqual(replacement);
  });

  it('filters against the latest source options after they are replaced', async () => {
    const { options, state } = createComposable();

    options.value = [
      { value: 'tank', label: 'Tank', aliases: ['Defender'] },
      { value: 'caster', label: 'Caster' },
    ];
    await nextTick();

    expect(state.filteredOptions.value.map(({ value }) => value)).toEqual(['tank', 'caster']);

    state.filter('defender', (callback: () => void) => callback());
    expect(state.filteredOptions.value.map(({ value }) => value)).toEqual(['tank']);
  });
});
