/**
 * Friendly colour set used across the app: categories on the POS, nav groups,
 * stat tiles. Each tone has a soft background, a strong foreground and a dot.
 * Foregrounds pass 4.5:1 contrast on their soft background.
 */
export type Tone = { key: string; soft: string; fg: string; dot: string };

export const TONES: Tone[] = [
  { key: "coral", soft: "#FFE9E2", fg: "#B4381A", dot: "#F26B4A" },
  { key: "mint", soft: "#DDF6EA", fg: "#11724A", dot: "#2BB673" },
  { key: "sky", soft: "#E0EEFF", fg: "#1D5BB8", dot: "#3B86F0" },
  { key: "grape", soft: "#EFE6FF", fg: "#6532B8", dot: "#8C5CF0" },
  { key: "sun", soft: "#FFF3D1", fg: "#8A5A00", dot: "#F5B529" },
  { key: "teal", soft: "#D9F5F3", fg: "#0E6B66", dot: "#1FB3A9" },
  { key: "rose", soft: "#FFE4EE", fg: "#B0245C", dot: "#EE4D8B" },
  { key: "lime", soft: "#ECF6D6", fg: "#4F6B0A", dot: "#8CBF26" },
];

export const toneByKey = (key: string) => TONES.find((t) => t.key === key) ?? TONES[0];

/** A stable tone for a list position (categories keep their colour while sorting stays the same). */
export const toneAt = (i: number) => TONES[((i % TONES.length) + TONES.length) % TONES.length];

/** A stable tone for any text (used when there is no list position, e.g. a business name). */
export function toneFor(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return toneAt(h);
}
