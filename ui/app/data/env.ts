import { getEnvironmentUrl as sdkEnvironmentUrl } from "@dynatrace-sdk/app-environment";

/** The URL of the environment this app runs in, without a trailing slash, or "" outside AppEngine. Never hard-coded. */
export const environmentUrl = (): string => {
  try {
    const u = (sdkEnvironmentUrl() ?? "").replace(/\/+$/, "");
    // Outside AppEngine the SDK returns a placeholder host, not an environment.
    return /^https:\/\/dynatrace\.com$/i.test(u) ? "" : u;
  } catch { return ""; }
};
