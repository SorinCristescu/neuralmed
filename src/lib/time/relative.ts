// Minimal Romanian relative-time formatter for the review queue's "draft
// age" (TASK-043). Deliberately tiny and dependency-free — the queue only
// needs coarse buckets ("acum 3 min", "acum 2 h", "acum 1 zi"), and `now` is
// injected so it stays pure/testable.

// Romanian numeral agreement: 1 and 2–19 take the noun directly ("2 ore"),
// but 20 and up need the "de" linker ("20 de ore"). ("min" stays abbreviated,
// where "de" is conventionally dropped.)
export function deLinker(n: number): string {
  return n >= 20 ? "de " : "";
}

export function relativeTimeRo(date: Date, now: Date): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (seconds < 60) return "chiar acum";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `acum ${minutes} min`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `acum ${hours} ${deLinker(hours)}${hours === 1 ? "oră" : "ore"}`;
  }

  const days = Math.floor(hours / 24);
  return `acum ${days} ${deLinker(days)}${days === 1 ? "zi" : "zile"}`;
}
