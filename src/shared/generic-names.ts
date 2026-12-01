/**
 * Artist and channel names made only of genre, mood and filler words.
 *
 * The AI-music lists contain a few names like "lofi", "soul tunes" or "country
 * blues". Matched by name alone, they hide real people who use the same plain
 * words, such as a SoundCloud account called "LoFi" with playlists from 2017.
 * These names are still matched by the service's own artist id; only matching
 * by name skips them.
 */

const GENERIC_WORDS = new Set(
  `lofi lo-fi chill chillhop chillout ambient jazz jazzy piano sleep sleepy sleeping relax relaxing relaxation study
  studying focus music musics beats beat rain rainy nature meditation calm vibes vibe cafe café coffee morning night
  lounge acoustic instrumental classical guitar hip hop hiphop hip-hop rnb soul pop rock edm house techno trap synthwave
  phonk playlist playlists mix mixes radio records songs sounds sound tunes tune love lovers lover happy sad dreams dream
  dreamy cozy soft smooth deep peaceful ocean waves white noise asmr spa yoga healing zen bossa nova latin country folk
  indie blues gospel worship christian kids baby lullaby lullabies christmas summer winter autumn spring fm tv official
  channel the and of collective orchestra ensemble band club studio media`.split(/\s+/),
);

/** True when every word of a (lower-case) name is a generic word. */
export function isGenericName(name: string): boolean {
  const words = name.toLowerCase().split(/[\s/&+]+/).filter(Boolean);
  return words.length > 0 && words.every((word) => GENERIC_WORDS.has(word));
}
