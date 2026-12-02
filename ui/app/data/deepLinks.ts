// Deep links into Dynatrace, built through the navigation SDK for the CURRENT environment (no host name in code).
// Outside AppEngine the SDK returns a placeholder; the helpers return null and the UI shows a disabled link.
// Intent ids and payload property names come from the target apps' manifests (`dtctl get apps <app-id> -o yaml`).
import { getAppLink, getIntentLink } from "@dynatrace-sdk/navigation";
import { environmentUrl } from "./env";

export const SDK_PLACEHOLDER = "https://dynatrace.com/";
const usable = (u: string | null | undefined): string | null => (u && u !== SDK_PLACEHOLDER ? u : null);

export function intentLink(payload: Record<string, unknown>, appId: string, intentId: string): string | null {
  try { return usable(getIntentLink(payload, appId, intentId)); } catch { return null; }
}
export function appLink(appId: string): string | null {
  try { return usable(getAppLink(appId)); } catch { return null; }
}
export function environmentAppUrl(appId: string, path = ""): string | null {
  const base = environmentUrl();
  if (!base || !/^[a-z0-9.-]+$/i.test(appId)) return null;
  return `${base}/ui/apps/${appId}/${path.replace(/^\/+/, "")}`;
}

/** Entity id format the entity intents declare: TYPE-<16 hex>. */
export const ENTITY_ID = /^[A-Z0-9_]+-[0-9A-F]{16}$/;

interface Target { appId: string; intentId: string; prop: string; appName: string }
const infra = (intentId: string): Target => ({ appId: "dynatrace.infraops", intentId, prop: "nodeId", appName: "Infrastructure & Operations" });
const k8s = (t: string): Target => ({ appId: "dynatrace.kubernetes", intentId: `view-entity-dt.smartscape.${t}`, prop: "nodeId", appName: "Kubernetes" });
const TOPOLOGY: Target = { appId: "dynatrace.smartscape", intentId: "view_topology_in_context", prop: "id", appName: "Smartscape" };

export const ENTITY_TARGETS: Record<string, Target> = {
  HOST: infra("view_host"),
  PROCESS: infra("view_smartscape_process"),
  CONTAINER: infra("view_smartscape_container"),
  SERVICE: { appId: "dynatrace.services", intentId: "view-entity-dt.smartscape.service", prop: "nodeId", appName: "Services" },
  K8S_CLUSTER: k8s("k8s_cluster"),
  K8S_NAMESPACE: k8s("k8s_namespace"),
  K8S_NODE: k8s("k8s_node"),
  K8S_POD: k8s("k8s_pod"),
  K8S_DEPLOYMENT: k8s("k8s_deployment"),
};

/** The entity type prefix of an id, e.g. "HOST" for a host id (HOST- plus 16 hex digits). */
export const entityType = (id: string): string | null => (ENTITY_ID.test(id) ? id.slice(0, id.lastIndexOf("-")) : null);

/** Which app an entity opens in. Unknown types open in the topology view; a malformed id gets no link. */
export function entityTarget(type: string, id: string): Target | null {
  if (!ENTITY_ID.test(id)) return null;
  const t = ENTITY_TARGETS[type.toUpperCase()];
  return t && id.startsWith(`${type.toUpperCase()}-`) ? t : TOPOLOGY;
}
export function entityLink(type: string, id: string): string | null {
  const t = entityTarget(type, id);
  return t ? intentLink({ [t.prop]: id }, t.appId, t.intentId) : null;
}
export const topologyLink = (id: string): string | null => (ENTITY_ID.test(id) ? intentLink({ [TOPOLOGY.prop]: id }, TOPOLOGY.appId, TOPOLOGY.intentId) : null);

export function notebookLink(dql: string, title?: string): string | null {
  if (!dql.trim()) return null;
  return intentLink(title ? { "dt.query": dql, title } : { "dt.query": dql }, "dynatrace.notebooks", "view-query");
}
export function logsLink(dql: string): string | null {
  if (!dql.trim()) return null;
  return intentLink({ "dt.query": dql }, "dynatrace.logs", "view_query");
}

/** DQL string literal. JSON string syntax is valid DQL string syntax. */
export const dqlString = (s: string): string => JSON.stringify(s);

/** Logs for one host, newest first. The id is checked, so no user text reaches the query unescaped. */
export function entityLogsDql(entityId: string, hostName = "", from = "now()-2h"): string | null {
  if (entityType(entityId) !== "HOST") return null;
  const byName = hostName ? ` or host.name == ${dqlString(hostName)}` : "";
  return `fetch logs, from:${from}\n| filter dt.smartscape.host == ${dqlString(entityId)} or dt.entity.host == ${dqlString(entityId)}${byName}\n| sort timestamp desc\n| limit 200`;
}
export function entityLogsLink(entityId: string, hostName = ""): string | null {
  const dql = entityLogsDql(entityId, hostName);
  return dql ? logsLink(dql) : null;
}
