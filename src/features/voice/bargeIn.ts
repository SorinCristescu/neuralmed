// Barge-in rules for the voice relay: when the caller talks over the
// receptionist. Pure, so the relay's behaviour is testable without audio.
//
//   * real speech stops the receptionist as soon as the PARTIAL transcript
//     shows it — not when the caller has finished the whole sentence;
//   * listening sounds ("mhm", "da, da", "aha") neither cut the receptionist
//     nor become a turn — except a "da" answering a read-back ("Confirmați?");
//   * protected lines (112, the AI disclosure, goodbye, transfer) are never cut;
//   * what was cut is cut from the record too: only the heard words stay.

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const BACKCHANNEL = new Set([
  "mhm", "mmm", "hm", "hmm", "aha", "ihi", "aham", "da", "ok", "okay", "bine", "inteleg", "asa", "sigur", "exact", "corect",
]);

/** Only listening sounds ("mhm", "da, da", "înțeleg"), nothing to answer. */
export function isBackchannel(text: string): boolean {
  const words = normalize(text).split(" ").filter(Boolean);
  return words.length > 0 && words.length <= 3 && words.every((w) => BACKCHANNEL.has(w));
}

/** Stop talking now? Any real word does it; a backchannel does not. */
export function shouldCutOnPartial(partial: string, opts: { protectedLine: boolean }): boolean {
  if (opts.protectedLine) return false;
  const t = normalize(partial);
  if (!t) return false;
  return !isBackchannel(t);
}

/** The receptionist is reading back an action and waiting for yes/no. */
export function isReadBackQuestion(text: string | null): boolean {
  return !!text && /(Confirmați|Sunteți sigur)\?\s*$/u.test(text.trim());
}

/** The words of `text` heard when playback stopped at `fraction` (0..1). */
export function heardPortion(text: string, fraction: number): string {
  if (fraction >= 0.98) return text;
  if (fraction <= 0) return "";
  const words = text.split(/\s+/).filter(Boolean);
  const n = Math.max(0, Math.floor(words.length * fraction));
  return words.slice(0, n).join(" ");
}
