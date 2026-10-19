import { requirePage } from "@/lib/auth/page-scope";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePage("organization");
  return children;
}
