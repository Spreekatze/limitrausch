<template>
  <q-btn color="primary" icon="download" :loading="isExporting" @click="openDialog">
    <q-tooltip>Wochenbild exportieren</q-tooltip>
  </q-btn>
  <q-dialog v-model="showDialog">
    <q-card style="min-width: 320px">
      <q-card-section class="text-h6">Wochenbild exportieren</q-card-section>
      <q-card-section v-if="guilds.length > 1">
        <q-select
          v-model="selectedGuildId"
          :options="guilds"
          option-label="name"
          option-value="id"
          emit-value
          map-options
          outlined
          label="Server auswählen"
        />
      </q-card-section>
      <q-card-section v-if="selectedGuild">
        Möchtest du das Wochenbild für
        <i class="export-guild">{{ selectedGuild.name }}</i> exportieren?
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="Abbrechen" :disable="isExporting" v-close-popup />
        <q-btn
          flat
          color="primary"
          label="Exportieren"
          :loading="isExporting"
          :disable="!selectedGuild"
          @click="downloadWeekAsImage"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import type { Event, UserGuild } from '@limitrausch/contracts';
import { computed, ref } from 'vue';
import { useNotify } from '@/composable/useNotify';
import { downloadWeeklyCalendarAsImage } from '@/utils/calendar-export';
import { filterCalendarEventsByGuild } from '@/utils/calendar-event-filter';

const props = defineProps<{
  guilds: UserGuild[];
  weekDays: Date[];
  eventsByDay: ReadonlyMap<string, Event[]>;
}>();

const notify = useNotify();
const isExporting = ref(false);
const showDialog = ref(false);
const selectedGuildId = ref<string | null>(null);

const selectedGuild = computed(
  () => props.guilds.find((guild) => guild.id === selectedGuildId.value) ?? null,
);

function openDialog(): void {
  if (props.guilds.length === 0) {
    return;
  }

  selectedGuildId.value = props.guilds.length === 1 ? (props.guilds[0]?.id ?? null) : null;
  showDialog.value = true;
}

async function downloadWeekAsImage(): Promise<void> {
  const guild = selectedGuild.value;
  if (isExporting.value || !guild) {
    return;
  }

  isExporting.value = true;

  try {
    if (props.weekDays.length === 0) {
      throw new Error('Die ausgewählte Kalenderwoche konnte nicht gefunden werden.');
    }

    const guildEventsByDay = filterCalendarEventsByGuild(props.eventsByDay, guild.id);

    await downloadWeeklyCalendarAsImage(props.weekDays, guildEventsByDay, guild.name);
    showDialog.value = false;
  } catch (error) {
    notify.error(error instanceof Error ? error.message : String(error));
  } finally {
    isExporting.value = false;
  }
}
</script>

<style lang="scss" scoped>
.export-guild {
  font-weight: bold;
  color: var(--q-primary);
}
</style>
