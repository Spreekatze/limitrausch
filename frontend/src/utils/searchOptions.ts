import type { LocalizedLabels, LocalizedAliases } from '@limitrausch/contracts';
import type { Ref } from 'vue';

export interface SearchOption {
  value: string | number;
  label: string;
  aliases?: string[];
}

export function filterOptions<T extends SearchOption>(
  input: string,
  update: (callback: () => void) => void,
  options: T[],
  filteredOptions: Ref<T[]>,
) {
  update(() => {
    const search = input.toLowerCase().trim();

    filteredOptions.value = options.filter((option) => {
      return [option.label, ...(option.aliases ?? [])].some((text) =>
        text.toLowerCase().includes(search),
      );
    });
  });
}

export function createLocalizedSearchFields(
  labels: LocalizedLabels,
  locale: string,
  aliases?: LocalizedAliases,
): Pick<SearchOption, 'label' | 'aliases'> {
  return {
    label: labels[locale.startsWith('de') ? 'de' : 'en'],
    aliases: [labels.de, labels.en, ...(aliases?.de ?? []), ...(aliases?.en ?? [])],
  };
}
