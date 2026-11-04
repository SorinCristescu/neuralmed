// All Documentație screenshots, one file per docs section under ./ecrane.
// Captured by `npm run docs:capture`, compared by `npm run docs:check`; rules
// for writing a shot: docs/documentatie-ghid-autor.md.
import { ASISTENT_AI } from "./ecrane/asistent-ai";
import { COMUNICARE } from "./ecrane/comunicare-cu-pacientii";
import { CONFIGURARE_CABINET } from "./ecrane/configurare-cabinet";
import { CONSULTATIA } from "./ecrane/consultatia";
import { DEMO } from "./ecrane/demo";
import { DOCUMENTE } from "./ecrane/documente";
import { FORMULARE } from "./ecrane/formulare";
import { INTREBARI_FRECVENTE } from "./ecrane/intrebari-frecvente";
import { PACIENTI } from "./ecrane/pacienti";
import { PLATFORMA } from "./ecrane/platforma";
import { PRIMII_PASI } from "./ecrane/primii-pasi";
import { PROGRAMARI } from "./ecrane/programari";
import { RAPOARTE } from "./ecrane/rapoarte";
import { RECEPTIE_SI_TABLETE } from "./ecrane/receptie-si-tablete";
import { TELEMEDICINA } from "./ecrane/telemedicina";
import type { ShotDef } from "./ecrane/types";

export type { Persona, ShotDef } from "./ecrane/types";
export { DEFAULT_VIEWPORT } from "./ecrane/types";

export const SHOTS: ShotDef[] = [
  ...PRIMII_PASI,
  ...PROGRAMARI,
  ...PACIENTI,
  ...CONSULTATIA,
  ...TELEMEDICINA,
  ...DOCUMENTE,
  ...FORMULARE,
  ...RECEPTIE_SI_TABLETE,
  ...COMUNICARE,
  ...ASISTENT_AI,
  ...RAPOARTE,
  ...CONFIGURARE_CABINET,
  ...PLATFORMA,
  ...INTREBARI_FRECVENTE,
  ...DEMO,
];

export function shotById(id: string): ShotDef | undefined {
  return SHOTS.find((s) => s.id === id);
}
