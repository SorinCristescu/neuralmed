// Pre-paint theme class, per the bundled Next guide "Preventing Flash
// Before Hydration": a plain inline <script> in <head>, injected with
// dangerouslySetInnerHTML, runs synchronously during HTML parsing — before
// first paint. React dev-warns about (and never executes) <script> tags
// produced during CLIENT renders — e.g. an errored route replaying the root
// layout — so per the guide the type flips to "text/plain" on the client
// pass (ignored by the browser) and suppressHydrationWarning absorbs the
// attribute mismatch. (The previous next/script beforeInteractive-with-
// children version triggered exactly that warning.) Keys mirror
// theme-provider.tsx.
const THEME_INIT = `(function(){try{var t=localStorage.getItem("nm-theme")||localStorage.getItem("theme");if(t==="dark")document.documentElement.classList.add("dark");}catch(e){}})();`;

export function ThemeScript() {
  return (
    <script
      id="nm-theme-init"
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: THEME_INIT }}
    />
  );
}
