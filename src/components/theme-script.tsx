"use client";

// Pre-paint theme class, per the bundled Next guide "Preventing Flash
// Before Hydration": a plain inline <script> in <head>, injected with
// dangerouslySetInnerHTML, runs synchronously during HTML parsing — before
// first paint. React dev-errors on (and never executes) <script> tags
// created during CLIENT renders — e.g. an errored route replaying the root
// layout — UNLESS the type is a non-JavaScript MIME (react-dom's
// isScriptDataBlock). So per the guide the type flips to "text/plain" on
// client passes and suppressHydrationWarning absorbs the mismatch. This
// MUST be a client component: as a server component the type would be
// computed once on the server ("text/javascript") and carried into client
// replays via the RSC payload — re-triggering the exact warning. Keys
// mirror theme-provider.tsx.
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
