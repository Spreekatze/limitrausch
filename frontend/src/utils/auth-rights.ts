import { useAuthStore } from '@/stores/auth-store';

export function hasRightsOnSpecifiedGuild(guildId: string | undefined): boolean {
  const authStore = useAuthStore();
  const userGuilds = authStore.user?.userGuilds ?? [];
  if (
    userGuilds.find((guild) => guild.id === guildId)?.hasEventManagingRights ||
    userGuilds.find((guild) => guild.id === guildId)?.isAdminOrOwner
  ) {
    return true;
  }
  return false;
}
