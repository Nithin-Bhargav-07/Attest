import { run } from "./exec.js";

const API = (process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/$/, "");

function token(): string {
  const t = process.env.GITHUB_TOKEN;
  if (!t) throw new Error("GITHUB_TOKEN is not set");
  return t;
}

export function repo(): string {
  const r = process.env.GITHUB_REPO;
  if (!r) throw new Error("GITHUB_REPO is not set (owner/name)");
  return r;
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + path, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token()}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`GitHub ${init.method ?? "GET"} ${path} → ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

export interface PullRef {
  number: number;
  url: string;
  state: string;
  head: string;
}

/** Idempotent: a branch that already has a PR must not get a second one. */
export async function findPull(head: string): Promise<PullRef | undefined> {
  const owner = repo().split("/")[0];
  const pulls = await api<any[]>(`/repos/${repo()}/pulls?state=open&head=${owner}:${head}&per_page=10`);
  const p = pulls[0];
  return p ? { number: p.number, url: p.html_url, state: p.state, head: p.head.ref } : undefined;
}

export async function openPull(opts: {
  head: string;
  base?: string;
  title: string;
  body: string;
}): Promise<PullRef> {
  const existing = await findPull(opts.head);
  if (existing) return existing;
  const p = await api<any>(`/repos/${repo()}/pulls`, {
    method: "POST",
    body: JSON.stringify({ head: opts.head, base: opts.base ?? "main", title: opts.title, body: opts.body }),
  });
  return { number: p.number, url: p.html_url, state: p.state, head: p.head.ref };
}

export async function gateCheckRuns(ref: string): Promise<{ name: string; conclusion: string | null; url?: string }[]> {
  const body = await api<{ check_runs: any[] }>(`/repos/${repo()}/commits/${ref}/check-runs?per_page=50`);
  return (body.check_runs ?? []).map((c) => ({ name: c.name, conclusion: c.conclusion, url: c.html_url }));
}

/* ------------------------------- local git ------------------------------- */

export async function git(args: string[], cwd?: string) {
  const r = await run("git", args, { cwd });
  if (r.code !== 0) throw new Error(`git ${args.join(" ")} → ${r.code}\n${r.stderr || r.stdout}`);
  return r.stdout;
}

export async function ensureCleanTree(): Promise<void> {
  const out = await git(["status", "--porcelain"]);
  if (out.trim()) throw new Error(`working tree is dirty:\n${out}`);
}

export async function branchExists(name: string): Promise<boolean> {
  const r = await run("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${name}`]);
  return r.code === 0;
}

export async function headSha(): Promise<string> {
  return (await git(["rev-parse", "HEAD"])).trim();
}
