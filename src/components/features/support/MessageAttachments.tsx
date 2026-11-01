import type { SupportMessage } from "@/features/support/support";

/** A message's screenshots (#226): thumbnails that open the full image; a note once deleted. */
export function MessageAttachments({ message, urls }: { message: SupportMessage; urls: Record<string, string> }) {
  if (message.attachments.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Capturi de ecran">
      {message.attachments.map((a, i) => {
        const url = urls[a.id];
        return (
          <li key={a.id}>
            {url ? (
              <a href={url} target="_blank" rel="noreferrer" className="block size-24 border border-border-muted" aria-label={`Captura ${i + 1}, se deschide mare`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed storage URL */}
                <img src={url} alt={`Captura ${i + 1}`} className="size-full object-cover" />
              </a>
            ) : (
              <span className="inline-flex h-24 w-24 items-center justify-center border border-dashed border-border-muted p-2 text-center font-mono text-[10px] uppercase text-faint">
                Captură ștearsă
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
