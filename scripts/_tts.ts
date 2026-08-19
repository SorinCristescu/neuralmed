import { synthesizeUlawStream, ttsConfigured } from "@/lib/messaging/tts";
async function main() {
  console.log("ttsConfigured():", ttsConfigured());
  let bytes = 0, chunks = 0;
  const t0 = Date.now();
  try {
    await synthesizeUlawStream(
      "Bună ziua! Sunt asistentul virtual al cabinetului.",
      (c) => { bytes += c.length; chunks++; },
      fetch,
      "qjGjxc5szbbTGfofS1qy",
    );
    console.log(`OK chunks=${chunks} bytes=${bytes} in ${Date.now()-t0}ms`);
  } catch (e) {
    console.log("THREW:", (e as Error).message);
  }
  process.exit(0);
}
main();
