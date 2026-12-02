// Harness stand-in for ui/app/data/settingsApi.ts. The capture reads no enrichment rules, so none are shown (no invented rule names).
import type { EnrichmentRule } from "../../ui/app/data/rules";

export const ENRICHMENT_SCHEMA = "builtin:ingest.enrichment.config";
export const loadEnrichmentRules = (): Promise<EnrichmentRule[]> => Promise.resolve([]);
