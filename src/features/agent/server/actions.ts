"use server";

import { z } from "zod";

import { getPracticeContext } from "@/lib/auth/context";

import {
  createPairingCodeForContext,
  getJobStatusForContext,
  getMyCertificatesForContext,
  listDevicesForContext,
  requestInventoryForContext,
  revokeDeviceForContext,
  startProofForContext,
} from "./core";
import { agentDownloadsForContext } from "./releases";

// Server actions for Setări → CNAS și semnătură → Calculatoare (admin) and
// Profil → Certificatul meu (physician). Thin: identity from the session,
// everything else in core.ts.

const uuid = z.uuid();
const thumbprint = z.string().regex(/^[0-9a-f]{64}$/);

export async function createPairingCode() {
  return createPairingCodeForContext(await getPracticeContext());
}

export async function listAgentDevices(scope: "all" | "mine" = "all") {
  return listDevicesForContext(await getPracticeContext(), scope === "mine" ? "mine" : "all");
}

export async function revokeAgentDevice(deviceId: string) {
  if (!uuid.safeParse(deviceId).success) return { ok: false as const, error: "Calculator invalid." };
  return revokeDeviceForContext(await getPracticeContext(), deviceId);
}

export async function refreshAgentInventory(deviceId: string) {
  if (!uuid.safeParse(deviceId).success) return { ok: false as const, error: "Calculator invalid." };
  return requestInventoryForContext(await getPracticeContext(), deviceId);
}

export async function getMyCertificates() {
  return getMyCertificatesForContext(await getPracticeContext());
}

export async function startCertificateProof(input: { deviceId: string; thumbprint: string }) {
  if (!uuid.safeParse(input.deviceId).success || !thumbprint.safeParse(input.thumbprint).success) {
    return { ok: false as const, error: "Certificat invalid." };
  }
  return startProofForContext(await getPracticeContext(), input);
}

export async function getAgentJobStatus(jobId: string) {
  if (!uuid.safeParse(jobId).success) return null;
  return getJobStatusForContext(await getPracticeContext(), jobId);
}

export async function getAgentDownloads() {
  return agentDownloadsForContext(await getPracticeContext());
}
