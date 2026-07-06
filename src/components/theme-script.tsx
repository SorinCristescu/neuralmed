// Pre-paint theme class (server component — the inline script renders into
// the initial HTML and executes in document order, before content paints).
// Deliberately NOT inside any client component: React 19 warns on <script>
// elements rendered during client renders, which is why next-themes' own
// injected script had to go. Keys mirror theme-provider.tsx.
const THEME_INIT = `(function(){try{var t=localStorage.getItem("nm-theme")||localStorage.getItem("theme");if(t==="dark")document.documentElement.classList.add("dark");}catch(e){}})();`;

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />;
}
