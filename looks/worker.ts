// Looks in a coordinator's session: its tools and its part of the prompt. Not here yet.
import type { HeldThing } from "@earendil-works/pi-roam/v1/worker/harness";
import type { CoordinatorKind } from "../contract.ts";

export const looksTools = (_held: HeldThing<typeof CoordinatorKind>) => [];
export const looksPrompt = (_held: HeldThing<typeof CoordinatorKind>) => [];
