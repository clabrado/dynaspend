// Reads the live ingest enrichment rules through the Settings API (scope settings:objects:read). Read-only.
import { settingsObjectsClient } from "@dynatrace-sdk/client-classic-environment-v2";
import { parseRules, type EnrichmentRule } from "./rules";

export const ENRICHMENT_SCHEMA = "builtin:ingest.enrichment.config";

export async function loadEnrichmentRules(): Promise<EnrichmentRule[]> {
  const out: unknown[] = [];
  let nextPageKey: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = nextPageKey
      ? await settingsObjectsClient.getSettingsObjects({ nextPageKey })
      : await settingsObjectsClient.getSettingsObjects({ schemaIds: ENRICHMENT_SCHEMA, scopes: "environment", fields: "objectId,value", pageSize: 500 });
    out.push(...(res.items ?? []));
    nextPageKey = res.nextPageKey;
    if (!nextPageKey) break;
  }
  return parseRules(out);
}
