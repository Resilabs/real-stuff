import type { SiteModule } from '../engine/context';
import type { SiteId } from '../shared/hosts';
import { genericModule } from './generic';
import { linkedinModule } from './linkedin';
import { facebookModule, instagramModule, threadsModule } from './meta';
import { appleMusicModule, soundcloudModule, spotifyModule, ytMusicModule } from './music';
import { pdfModule } from './pdf';
import { pinterestModule } from './pinterest';
import { redditModule } from './reddit';
import { altSearchModule, bingModule, googleModule } from './search';
import { tiktokModule } from './tiktok';
import { gmailModule, workspaceModule } from './workspace';
import { xModule } from './x';
import { youtubeModule } from './youtube';

/**
 * Programmatic module per site. Sites without an entry (IMDb, Amazon, eBay,
 * Microsoft 365) are handled entirely by cosmetic rules in rules/core.rules.
 */
export const SITE_MODULES: Partial<Record<SiteId, SiteModule>> = {
  google: googleModule,
  bing: bingModule,
  altsearch: altSearchModule,
  youtube: youtubeModule,
  ytmusic: ytMusicModule,
  tiktok: tiktokModule,
  x: xModule,
  instagram: instagramModule,
  facebook: facebookModule,
  threads: threadsModule,
  reddit: redditModule,
  pinterest: pinterestModule,
  linkedin: linkedinModule,
  spotify: spotifyModule,
  soundcloud: soundcloudModule,
  applemusic: appleMusicModule,
  gmail: gmailModule,
  gworkspace: workspaceModule,
  pdf: pdfModule,
  generic: genericModule,
};
