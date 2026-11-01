export const metadata = { title: "Suport" };

// No sesizare open: the list is the page (on a narrow screen it is all there is).
export default function SupportPage() {
  return (
    <p className="hidden p-8 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground lg:block">
      Alegeți o sesizare din listă sau trimiteți una nouă.
    </p>
  );
}
