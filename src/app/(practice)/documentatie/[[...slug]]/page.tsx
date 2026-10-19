import { DocsPageView, docsPageMetadata } from "@/components/features/docs/DocsView";
import { DOCS_BASE_URL } from "@/lib/docs/source";

type Props = { params: Promise<{ slug?: string[] }> };

export default async function DocumentatiePage({ params }: Props) {
  const { slug } = await params;
  return <DocsPageView base={DOCS_BASE_URL} slug={slug} />;
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return docsPageMetadata(slug);
}
