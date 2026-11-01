import "server-only";

// Opens an issue in the product repository (#225), with a fine-grained token
// that may only write issues there. Not configured → a clear refusal, so the
// button says what is missing instead of failing silently.

const API = "https://api.github.com";

export function githubIssuesConfigured(): boolean {
  return !!process.env.GITHUB_ISSUES_TOKEN?.trim();
}

function repo(): string {
  return process.env.GITHUB_ISSUES_REPO?.trim() || "SorinCristescu/neuralmed";
}

export async function createGithubIssue(issue: {
  title: string;
  body: string;
  labels: string[];
}): Promise<{ ok: true; number: number; url: string } | { ok: false; message: string }> {
  const token = process.env.GITHUB_ISSUES_TOKEN?.trim();
  if (!token) return { ok: false, message: "Legătura cu GitHub nu este configurată (GITHUB_ISSUES_TOKEN)." };
  try {
    const res = await fetch(`${API}/repos/${repo()}/issues`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(issue),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.error("[support/github] issue create failed:", res.status, (await res.text()).slice(0, 300));
      return { ok: false, message: `GitHub a refuzat crearea issue-ului (${res.status}).` };
    }
    const data = (await res.json()) as { number: number; html_url: string };
    return { ok: true, number: data.number, url: data.html_url };
  } catch (err) {
    console.error("[support/github] issue create error:", err instanceof Error ? err.message : err);
    return { ok: false, message: "GitHub nu a răspuns. Încercați din nou." };
  }
}
