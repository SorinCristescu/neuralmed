import { keepAssistantInScope } from "@/lib/auth/assistant-scope";

// Not part of an assistant's work: see keepAssistantInScope.
export default async function Layout({ children }: { children: React.ReactNode }) {
  await keepAssistantInScope();
  return children;
}
