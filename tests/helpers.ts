import YAML from "yaml";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, loadClassification, loadScoring, type AppConfig } from "../src/config/load.js";
import { ProfileSchema, type Profile, type SourceConfig } from "../src/config/schemas.js";
import type { AdapterResult, NormalizedJob } from "../src/core/types.js";
import { openDb, migrate, type Db } from "../src/db/client.js";

/** Synthetic test profile — generic, contains no real candidate data. */
export function testProfile(over: Partial<Profile> = {}): Profile {
  const base = YAML.parse(readFileSync(resolve(ROOT, "config/profile.example.yaml"), "utf8"));
  base.candidate.location = "New York, NY";
  base.skills.verified = ["python", "typescript", "sql", "react"];
  base.projects = [{ name: "Demo API", summary: "REST API", technologies: ["python", "fastapi", "postgresql"], technologies_confirmed: true, domains: ["healthcare"] }];
  return ProfileSchema.parse({ ...base, ...over });
}

export function testConfig(over: { sources?: SourceConfig[] } = {}): AppConfig {
  return {
    profile: { profile: testProfile(), origin: "example" } as AppConfig["profile"],
    sources: over.sources ?? [],
    employers: [],
    scoring: loadScoring(),
    classification: loadClassification(),
  };
}

export async function memDb(): Promise<Db> {
  const db = openDb(":memory:");
  await migrate(db);
  return db;
}

let seq = 0;
export function job(over: Partial<NormalizedJob> = {}): NormalizedJob {
  seq++;
  return {
    source_key: "test-feed",
    source_job_id: `j${seq}`,
    company: "Acme Robotics",
    title: "Software Engineer, New Grad",
    locations: ["New York, NY"],
    remote_type: "onsite",
    url: `https://boards.greenhouse.io/acme/jobs/${1000 + seq}`,
    official: false,
    active: true,
    description: "We are hiring new graduates. Requirements: Bachelor's degree in Computer Science. Experience with Python. Preferred: React.",
    ...over,
  };
}

export function result(jobs: NormalizedJob[], hash = String(Math.random())): AdapterResult {
  return { jobs, stats: { total_listings: jobs.length, unique_companies: new Set(jobs.map((j) => j.company)).size, bytes: 100, not_modified: false }, content_hash: hash };
}

export function feedSource(key: string, over: Partial<SourceConfig> = {}): SourceConfig {
  return {
    key,
    name: key,
    kind: "simplify_style",
    url: `https://raw.githubusercontent.com/example/${key}/main/listings.json`,
    enabled: true,
    permission: "permitted",
    license: "MIT",
    attribution: `Data: ${key}`,
    poll_every_min: 10,
    priority: "important",
    ...over,
  } as SourceConfig;
}
