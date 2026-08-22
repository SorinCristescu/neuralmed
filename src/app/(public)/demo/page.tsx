import { redirect } from "next/navigation";

// The demo form lives on /contact now; keep the old URL working (it is on
// printed material and in sent emails).
export default function DemoPage() {
  redirect("/contact#demo");
}
