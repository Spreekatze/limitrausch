import { describe, expect, it } from 'vitest';
import { getGuildIconUrl } from '../discordGuild';

describe('Discord guild icon URLs', () => {
  it.each([undefined, ''])('uses the local placeholder when the guild ID is %j', (id) => {
    expect(getGuildIconUrl(id, 'icon')).toBe('img:~/assets/icons/xiv.png');
  });

  it.each([null, undefined, ''])('returns no remote icon when the icon is %j', (icon) => {
    expect(getGuildIconUrl('guild-1', icon)).toBe('');
  });

  it.each([
    ['a_animated', 'gif'],
    ['static', 'png'],
  ])('uses icon hash %s with extension %s', (icon, extension) => {
    expect(getGuildIconUrl('guild-1', icon)).toBe(
      `img:https://cdn.discordapp.com/icons/guild-1/${icon}.${extension}?size=128`,
    );
  });

  it('prioritizes the local placeholder when both guild ID and icon are missing', () => {
    expect(getGuildIconUrl(undefined, undefined)).toBe('img:~/assets/icons/xiv.png');
  });
});
