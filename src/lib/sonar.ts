/**
 * SonarQube Cloud reads. Public projects answer unauthenticated; a token only raises the rate limit
 * and unlocks the org-scoped rule catalogue.
 */

export interface SonarIssue {
  key: string;
  rule: string;
  severity: string;
  type: string;
  component: string;
  path: string;
  line?: number;
  message: string;
  status: string;
}

const BASE = process.env.SONAR_HOST_URL?.replace(/\/$/, "") || "https://sonarcloud.io";

function authHeader(): Record<string, string> {
  const token = process.env.SONAR_TOKEN;
  if (!token) return {};
  return { Authorization: `Basic ${Buffer.from(`${token}:`).toString("base64")}` };
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see .env.example)`);
  return v;
}

async function get<T>(path: string, params: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: { ...authHeader() }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Sonar ${path} → ${res.status} ${res.statusText}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

export function projectKey(): string {
  return required("SONAR_PROJECT_KEY");
}

export interface FindingStatus {
  issueKey: string;
  branch: string;
  checkedAt: string;
  verdict: "fixed" | "open" | "unverified";
  status?: string;
  resolution?: string;
  reason: string;
}

/** Observe the original issue on a branch; absence and administrative resolutions are not fixes. */
export async function findingStatus(issueKey: string, branch = "main"): Promise<FindingStatus> {
  const checkedAt = new Date().toISOString();
  const result: FindingStatus = { issueKey, branch, checkedAt, verdict: "unverified", reason: "Sonar did not confirm a fix" };
  try {
    const project = projectKey();
    const body = await get<{ issues?: unknown }>("/api/issues/search", {
      componentKeys: project, issues: issueKey, branch, ps: 100,
    });
    if (!Array.isArray(body.issues)) return { ...result, reason: "Sonar returned an unexpected response" };
    const matches = body.issues.filter((entry: any) => entry?.key === issueKey && typeof entry.component === "string" && (entry.component === project || entry.component.startsWith(project + ":")));
    if (matches.length !== 1) return { ...result, reason: "Original issue was not uniquely found in this project and branch" };
    const issue = matches[0] as { status?: unknown; resolution?: unknown };
    const status = typeof issue.status === "string" ? issue.status.toUpperCase() : undefined;
    const resolution = typeof issue.resolution === "string" ? issue.resolution.toUpperCase() : undefined;
    if (resolution === "FIXED" && (status === "CLOSED" || status === "RESOLVED")) {
      return { ...result, status, resolution, verdict: "fixed", reason: "Sonar reports the original issue fixed on this branch" };
    }
    if (status === "OPEN" || status === "CONFIRMED" || status === "REOPENED") {
      return { ...result, status, resolution, verdict: "open", reason: "Sonar still reports the original issue open on this branch" };
    }
    return { ...result, status, resolution, reason: "Sonar did not report a fixed resolution" };
  } catch {
    return { ...result, reason: "Sonar lookup failed; check access and try again" };
  }
}

export async function listIssues(opts: { pageSize?: number; maxPages?: number } = {}): Promise<SonarIssue[]> {
  const pageSize = opts.pageSize ?? 100;
  const maxPages = opts.maxPages ?? 5;
  const out: SonarIssue[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const body = await get<{ issues: any[]; paging?: { total: number } }>("/api/issues/search", {
      componentKeys: projectKey(),
      statuses: "OPEN,CONFIRMED",
      ps: pageSize,
      p: page,
      additionalFields: "rules",
    });
    for (const i of body.issues ?? []) {
      out.push({
        key: i.key,
        rule: i.rule,
        severity: String(i.severity ?? i.softwareQuality ?? "MAJOR"),
        type: String(i.type ?? i.kind ?? "CODE_SMELL"),
        component: i.component,
        path: String(i.component ?? "").split(":").pop() ?? "",
        line: i.line,
        message: i.message,
        status: i.status,
      });
    }
    const total = body.paging?.total ?? out.length;
    if (out.length >= total) break;
  }
  return out;
}

export interface GateStatus {
  status: "OK" | "ERROR" | "WARN" | "NONE" | string;
  conditions: { metric: string; status: string; actual?: string; error?: string }[];
}

export async function gateStatus(branch = "main"): Promise<GateStatus> {
  // SonarQube Cloud returns the long field names (metricKey/actualValue/errorThreshold);
  // older docs show the short ones. Normalise so reports do not print "undefined".
  const body = await get<{ projectStatus?: any }>("/api/qualitygates/project_status", {
    projectKey: projectKey(),
    branch,
  });
  const raw = body.projectStatus ?? {};
  return {
    status: raw.status ?? "NONE",
    conditions: (raw.conditions ?? []).map((c: any) => ({
      metric: String(c.metricKey ?? c.metric ?? ""),
      status: String(c.status ?? ""),
      actual: c.actualValue ?? c.actual,
      error: c.errorThreshold ?? c.error,
    })),
  };
}

export async function ruleExists(ruleKey: string): Promise<{ exists: boolean; name?: string; type?: string }> {
  const org = process.env.SONAR_ORGANIZATION;
  try {
    const body = await get<{ rule: { key: string; name: string; type: string } }>("/api/rules/show", {
      key: ruleKey,
      organization: org,
    });
    return { exists: true, name: body.rule.name, type: body.rule.type };
  } catch {
    return { exists: false };
  }
}
