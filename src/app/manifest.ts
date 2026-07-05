import type { MetadataRoute } from "next";

// PWA manifest (TASK-014): installable, standalone, Romanian. Physicians
// launch straight into the practice app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "NeuralMed",
    short_name: "NeuralMed",
    description:
      "Automatizează munca din jurul actului medical — recepție, documentație clinică, follow-up și raportare CNAS.",
    lang: "ro",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#4a6af6",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
