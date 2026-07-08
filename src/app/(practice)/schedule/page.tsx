import { redirect } from "next/navigation";

// The staff calendar lives at /appointments (the nav's "Programări" entry).
// This route exists in older links/docs — keep it as an alias.
export default function Page() {
  redirect("/appointments");
}
