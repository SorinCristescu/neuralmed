import { DocsPageView, docsPageMetadata } from "@/components/features/docs/DocsView";

type Props = { params: Promise<{ slug?: string[] }> };

export default async function DocumentatiePage({ params }: Props) {
  const { slug } = await params;
  return <DocsPageView slug={slug} />;
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return docsPageMetadata(slug);
}
