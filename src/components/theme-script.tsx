import Script from "next/script";

// Pre-paint theme class. Served through next/script (beforeInteractive →
// injected into <head> by Next's script pipeline, executed before
// hydration) instead of a raw <script> element: React 19 warns about —
// and never executes — script tags rendered during client renders, e.g.
// when an errored route replays the layout on the client. Keys mirror
// theme-provider.tsx.
const THEME_INIT = `(function(){try{var t=localStorage.getItem("nm-theme")||localStorage.getItem("theme");if(t==="dark")document.documentElement.classList.add("dark");}catch(e){}})();`;

export function ThemeScript() {
  return (
    // The no-before-interactive-script-outside-document rule predates the
    // App Router; the next/script docs explicitly place beforeInteractive
    // in app/layout.tsx.
    // eslint-disable-next-line @next/next/no-before-interactive-script-outside-document
    <Script id="nm-theme-init" strategy="beforeInteractive">
      {THEME_INIT}
    </Script>
  );
}
