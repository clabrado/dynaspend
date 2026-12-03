// A host, app, process, service or cluster name that click-throughs to Dynatrace for the current environment.
import React from "react";
import { appLink, entityLink, entityType, topologyLink } from "../data/deepLinks";
import { DtLink } from "./DtLink";

export function EntityName({ type, id, name, testId }: { type: string; id: string; name: string; testId?: string }) {
  const href = entityLink(type, id) ?? (entityType(id) ? topologyLink(id) : null);
  return <DtLink href={href} testId={testId ?? `entity-link-${id}`}>{name}</DtLink>;
}

export function ClusterName({ name, id, testId }: { name: string; id?: string | null; testId?: string }) {
  if (!name) return null;
  return id ? <EntityName type="K8S_CLUSTER" id={id} name={name} testId={testId} /> : <span>{name}</span>;
}

/** A RUM application entity id, or a Dynatrace app id such as dynatrace.notebooks. */
export function AppName({ id, testId }: { id: string; testId?: string }) {
  const type = entityType(id);
  const href = type ? (entityLink(type, id) ?? topologyLink(id)) : (id.includes(".") ? appLink(id) : null);
  return <DtLink href={href} testId={testId ?? `entity-link-${id}`}>{id}</DtLink>;
}
