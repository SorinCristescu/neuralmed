"use client";

import dynamic from "next/dynamic";

// The camera runs only in the browser.
export const TestCallLoader = dynamic(() => import("./TestCall"), {
  ssr: false,
  loading: () => <p className="font-mono text-xs text-faint">Se pregătește apelul de test…</p>,
});
