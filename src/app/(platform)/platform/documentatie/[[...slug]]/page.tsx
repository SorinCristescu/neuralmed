import { DocsPageView, docsPageMetadata } from "@/components/features/docs/DocsView";
import { PLATFORM_DOCS_BASE_URL } from "@/lib/docs/reader";

type Props = { params: Promise<{ slug?: string[] }> };

export default async function PlatformDocumentatiePage({ params }: Props) {
  const { slug } = await params;
  return <DocsPageView base={PLATFORM_DOCS_BASE_URL} slug={slug} />;
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return docsPageMetadata(slug);
}
