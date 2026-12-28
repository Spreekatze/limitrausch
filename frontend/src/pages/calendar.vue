<template>
  <div class="events-page">
    <div class="calendar-page-header">
      <h3>Event-Kalendar</h3>
    </div>
    <div class="calendar-toolbar">
      <div class="calendar-toolbar__left">
        <q-select
          v-model="calendarViewMonthly"
          :options="calendarOptions"
          emit-value
          map-options
          outlined
          dense
          class="calendar-view-select"
        />
        <CalendarEventFilter v-model="eventFilters" :events="events" />
      </div>

      <div class="calendar-toolbar__navigation">
        <q-btn
          flat
          round
          icon="chevron_left"
          aria-label="Vorheriger Zeitraum"
          @click="navigateCalendar(-1)"
        />
        <div class="calendar-toolbar__month">{{ displayedMonth }}</div>
        <q-btn
          flat
          round
          icon="chevron_right"
          aria-label="Nächster Zeitraum"
          @click="navigateCalendar(1)"
        />
      </div>

      <div class="calendar-toolbar__actions">
        <div class="weekly-export-controls">
          <q-btn
            color="primary"
            icon="download"
            label="Wochenbild exportieren"
            :loading="isExporting"
            @click="downloadWeekAsImage"
          />
          <q-btn
            color="primary"
            icon="add"
            label="Event erstellen"
            @click="showCreateDialog = true"
          />
        </div>
      </div>
    </div>
    <ListCalendar
      v-if="$q.screen.width < 1170"
      :events-by-day="eventsByDay"
      :displayed-weeks="displayedWeeks"
    />
    <Calendar
      v-else
      :events-by-day="eventsByDay"
      :displayed-weeks="displayedWeeks"
      :view-monthly="calendarViewMonthly"
      :current-date="currentDate"
    />
  </div>
  <q-dialog v-model="showCreateDialog">
    <q-card style="min-width: 350px">
      <GuildSelect
        v-model="guild"
        :guilds="authStore.user?.manageableGuilds ?? []"
        placeholder="Server auswählen/eingeben"
        @update:model-value="onGuildSelected"
      />
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { getEvents, type Event } from '../api/events';
import { getMonthlyCalendarStartDate } from '../utils/calendar';
import { type UserGuild } from '@limitrausch/contracts';
import Calendar from '@/components/calendar/Calendar.vue';
import CalendarEventFilter from '@/components/calendar/CalendarEventFilter.vue';
import { useAuthStore } from '@/stores/auth-store';
import { downloadWeeklyCalendarAsImage } from '../utils/calendar-export';
import ListCalendar from '@/components/calendar/ListCalendar.vue';
import { useRouter } from 'vue-router';
import { useNotify } from '@/composable/useNotify';
import { getUserErrorMessage } from '@/utils/error-messages';
import GuildSelect from '@/components/GuildSelect.vue';
import {
  createCalendarEventFilters,
  filterCalendarEvents,
  type CalendarEventFilters,
} from '@/utils/calendar-event-filter';

definePage({
  path: '/kalender',
  alias: ['/calendar'],
});

const authStore = useAuthStore();
const notify = useNotify();
const isExporting = ref(false);

const currentDate = ref(new Date());
const calendarViewMonthly = ref<boolean>(true);
const calendarOptions: { label: string; value: boolean }[] = [
  { label: 'Monat', value: true },
  { label: 'Woche', value: false },
];
const events = ref<Event[]>([]);
const eventFilters = ref<CalendarEventFilters>(createCalendarEventFilters());
const eventsByDay = computed(() => {
  const groupedEvents = new Map<string, Event[]>();

  for (const event of filterCalendarEvents(events.value, eventFilters.value)) {
    const key = new Date(event.startTime * 1000).toDateString();
    const dayEvents = groupedEvents.get(key) ?? [];
    dayEvents.push(event);
    groupedEvents.set(key, dayEvents);
  }

  for (const dayEvents of groupedEvents.values()) {
    dayEvents.sort((first, second) => first.startTime - second.startTime);
  }

  return groupedEvents;
});
const displayedMonth = computed(() =>
  currentDate.value.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }),
);
const monthlyWeeksDateArray = computed(() => generateMonthlyWeekArray(currentDate.value));
const displayedWeeks = computed(() => generateDisplayedWeekDates());

const showCreateDialog = ref<boolean>(false);
const guild = ref<UserGuild | null>(null);
const router = useRouter();

onMounted(() => {
  getEvents(getMonthlyCalendarStartDate())
    .then((response) => {
      events.value = response.postedEvents;
    })
    .catch((error: unknown) => {
      notify.error(getUserErrorMessage(error));
    });
});

async function downloadWeekAsImage(): Promise<void> {
  if (isExporting.value) {
    return;
  }

  isExporting.value = true;

  try {
    const week = monthlyWeeksDateArray.value.filter((week) =>
      week.some((day) => day.toDateString() === currentDate.value.toDateString()),
    );
    const selectedWeek = week[0];
    if (!selectedWeek) {
      throw new Error('Die ausgewählte Kalenderwoche konnte nicht gefunden werden.');
    }
    await downloadWeeklyCalendarAsImage(selectedWeek, eventsByDay.value);
  } catch (error) {
    notify.error(error instanceof Error ? error.message : String(error));
  } finally {
    isExporting.value = false;
  }
}

function navigateCalendar(direction: -1 | 1): void {
  const date = new Date(currentDate.value);
  if (calendarViewMonthly.value) {
    currentDate.value = new Date(date.getFullYear(), date.getMonth() + direction, 1);
    return;
  }

  date.setDate(date.getDate() + direction * 7);
  currentDate.value = date;
}

function generateMonthlyWeekArray(date: Date): Date[][] {
  const year = date.getFullYear();
  const month = date.getMonth();
  const firstDayOfMonth = new Date(year, month, 1);
  const leadingDays = (firstDayOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const calendarLength = Math.ceil((leadingDays + daysInMonth) / 7) * 7;

  const dates = Array.from(
    { length: calendarLength },
    (_, index) => new Date(year, month, index - leadingDays + 1),
  );

  return Array.from({ length: calendarLength / 7 }, (_, weekIndex) =>
    dates.slice(weekIndex * 7, (weekIndex + 1) * 7),
  );
}

function generateDisplayedWeekDates() {
  if (calendarViewMonthly.value) {
    return monthlyWeeksDateArray.value;
  }
  return monthlyWeeksDateArray.value.filter((week) =>
    week.some((day) => day.toDateString() === currentDate.value.toDateString()),
  );
}

function onGuildSelected(selectedGuild: UserGuild | null) {
  if (selectedGuild === null) {
    return;
  }
  showCreateDialog.value = false;
  void router.push({ path: '/event/neu', query: { serverId: selectedGuild.id } });
}
</script>

<style lang="scss" scoped src="../css/calendar/calendar-page.scss"></style>
