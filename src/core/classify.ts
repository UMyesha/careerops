import type { Category, ClassificationConfig } from "../config/schemas.js";
import { normCompany } from "./text.js";

const PRIMARY_ORDER: Category[] = ["big_tech", "fintech", "healthtech", "startups", "other_tech"];

export interface ClassifyInput {
  jobId?: string;
  company: string;
  title: string;
  description?: string;
  employerCategories?: Category[];
  employerTags?: string[];
  upstreamCategory?: unknown;
}

export function classify(cfg: ClassificationConfig, input: ClassifyInput): { category: Category; tags: string[] } {
  const tags = new Set<string>(input.employerTags ?? []);
  const nc = normCompany(input.company);
  const cats = new Set<Category>(input.employerCategories ?? []);

  if (cfg.big_tech_companies.some((b) => normCompany(b) === nc)) cats.add("big_tech");
  for (const c of cfg.employer_categories?.[nc] ?? []) cats.add(c);
  const hay = `${input.company} ${input.title} ${(input.description ?? "").slice(0, 3000)}`.toLowerCase();
  const nameHay = input.company.toLowerCase();
  for (const [cat, words] of Object.entries(cfg.keyword_rules) as [Category, string[]][]) {
    for (const w of words) {
      const re = new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "i");
      // Company-name hits are strong; description hits only add tags (descriptions mention many industries).
      if (re.test(nameHay)) cats.add(cat);
      else if (re.test(hay)) tags.add(`${cat}:mention`);
    }
  }
  const up = String(input.upstreamCategory ?? "").toLowerCase();
  if (/quant/.test(up)) cats.add("fintech");

  for (const c of cats) tags.add(c);
  let category: Category = PRIMARY_ORDER.find((c) => cats.has(c)) ?? "other_tech";
  const override = cfg.company_overrides[nc];
  if (override) category = override;
  const jo = input.jobId ? cfg.job_overrides[input.jobId]?.category : undefined;
  if (jo) category = jo;
  tags.add(category);
  return { category, tags: [...tags].sort() };
}
