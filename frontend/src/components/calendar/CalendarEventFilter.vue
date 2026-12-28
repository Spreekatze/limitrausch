<template>
  <q-btn flat round icon="filter_list" aria-label="Filter-Menü">
    <q-tooltip>Filter-Menü</q-tooltip>
    <q-menu>
      <q-list class="guild-filter-menu">
        <q-item v-if="selectedGuildIds.length > 0" clickable @click="resetFilters">
          <q-item-section>Filter zurücksetzen</q-item-section>
        </q-item>
        <q-separator v-if="selectedGuildIds.length > 0" />
        <q-item v-for="guild in guildOptions" :key="guild.id">
          <q-item-section>
            <q-checkbox v-model="selectedGuildIds" :val="guild.id" :label="guild.name" dense />
          </q-item-section>
        </q-item>
        <q-item v-if="guildOptions.length === 0">
          <q-item-section class="text-grey">Keine Server verfügbar</q-item-section>
        </q-item>
      </q-list>
    </q-menu>
    <q-badge v-if="selectedGuildIds.length > 0" color="primary" floating>
      {{ selectedGuildIds.length }}
    </q-badge>
  </q-btn>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Event } from '@limitrausch/contracts';
import {
  createCalendarEventFilters,
  getCalendarEventGuildOptions,
  type CalendarEventFilters,
} from '@/utils/calendar-event-filter';

const props = defineProps<{
  events: readonly Event[];
  modelValue: CalendarEventFilters;
}>();

const emit = defineEmits<{
  'update:modelValue': [filters: CalendarEventFilters];
}>();

const guildOptions = computed(() => getCalendarEventGuildOptions(props.events));
const selectedGuildIds = computed({
  get: () => props.modelValue.guildIds,
  set: (guildIds: string[]) => emit('update:modelValue', { ...props.modelValue, guildIds }),
});

function resetFilters(): void {
  emit('update:modelValue', createCalendarEventFilters());
}
</script>

<style lang="scss" scoped>
.guild-filter-menu {
  min-width: 220px;
  max-height: 320px;
  overflow-y: auto;
}
</style>
