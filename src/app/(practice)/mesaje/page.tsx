export const metadata = { title: "Mesaje" };

// No thread open: the list is the page (on a narrow screen it is all there is).
export default function MessagesPage() {
  return (
    <p className="hidden p-8 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground lg:block">
      Alegeți o conversație din listă.
    </p>
  );
}
