import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import YAML from "yaml";
import { normCompany } from "../core/text.js";
import {
  ProfileSchema,
  SourcesFileSchema,
  EmployersFileSchema,
  ScoringSchema,
  ClassificationSchema,
  type Profile,
  type SourceConfig,
  type EmployerConfig,
  type ScoringConfig,
  type ClassificationConfig,
} from "./schemas.js";

export const ROOT = resolve(import.meta.dirname, "..", "..");

function readYaml(rel: string): unknown {
  return YAML.parse(readFileSync(resolve(ROOT, rel), "utf8"));
}

/** Prefer a gitignored *.local.yaml override when present. */
function readConfig(name: string): unknown {
  const local = `config/${name}.local.yaml`;
  return readYaml(existsSync(resolve(ROOT, local)) ? local : `config/${name}.yaml`);
}

export interface LoadedProfile {
  profile: Profile;
  /** "private" when the real profile was loaded; "example" when falling back to the public template. */
  origin: "private" | "example";
}

export function loadProfile(env: NodeJS.ProcessEnv = process.env): LoadedProfile {
  const b64 = env.CANDIDATE_PROFILE_B64?.trim();
  if (b64) {
    const text = Buffer.from(b64, "base64").toString("utf8");
    return { profile: ProfileSchema.parse(YAML.parse(text)), origin: "private" };
  }
  const p = resolve(ROOT, env.CANDIDATE_PROFILE_PATH || "profile/profile.yaml");
  if (existsSync(p)) return { profile: ProfileSchema.parse(YAML.parse(readFileSync(p, "utf8"))), origin: "private" };
  return { profile: ProfileSchema.parse(readYaml("config/profile.example.yaml")), origin: "example" };
}

export function loadSources(): SourceConfig[] {
  return SourcesFileSchema.parse(readConfig("sources")).sources;
}

export function loadEmployers(): EmployerConfig[] {
  const list = EmployersFileSchema.parse(readConfig("employers")).employers;
  const seen = new Set<string>();
  for (const e of list) {
    if (e.ats === "none") continue;
    const k = `${e.ats}:${e.token.toLowerCase()}`;
    if (seen.has(k)) throw new Error(`Duplicate employer endpoint in employers.yaml: ${k}`);
    seen.add(k);
  }
  return list;
}

export function loadScoring(): ScoringConfig {
  return ScoringSchema.parse(readConfig("scoring"));
}

export function loadClassification(employers: EmployerConfig[] = loadEmployers()): ClassificationConfig {
  const c = ClassificationSchema.parse(readConfig("classification"));
  for (const e of employers) {
    const k = normCompany(e.name);
    if (k && e.categories.length && !c.employer_categories[k]) c.employer_categories[k] = e.categories;
  }
  return c;
}

export interface AppConfig {
  profile: LoadedProfile;
  sources: SourceConfig[];
  employers: EmployerConfig[];
  scoring: ScoringConfig;
  classification: ClassificationConfig;
}

export function loadAll(): AppConfig {
  const employers = loadEmployers();
  return {
    profile: loadProfile(),
    sources: loadSources(),
    employers,
    scoring: loadScoring(),
    classification: loadClassification(employers),
  };
}
