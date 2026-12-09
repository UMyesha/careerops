import type { Profile } from "../config/schemas.js";

/** Canonical skill -> regex aliases. Deterministic extraction from job text; no inference about the candidate. */
const SKILLS: Record<string, RegExp> = {
  python: /\bpython\b/i,
  java: /\bjava\b(?!script)/i,
  javascript: /\bjavascript\b|\bjs\b/i,
  typescript: /\btypescript\b/i,
  "c++": /\bc\+\+|\bcpp\b/i,
  "c#": /\bc#|\.net\b|\bdotnet\b/i,
  c: /\bc\b(?![+#])(?= *(,|and|or|\/|programming))/i,
  go: /\bgolang\b|\bgo\b(?= *(,|and|or|\/|programming|language|developer))/i,
  rust: /\brust\b/i,
  kotlin: /\bkotlin\b/i,
  swift: /\bswift\b/i,
  scala: /\bscala\b/i,
  ruby: /\bruby\b|\brails\b/i,
  php: /\bphp\b/i,
  sql: /\bsql\b/i,
  postgresql: /\bpostgres(ql)?\b/i,
  mysql: /\bmysql\b/i,
  mongodb: /\bmongo(db)?\b/i,
  redis: /\bredis\b/i,
  react: /\breact(\.js|js)?\b/i,
  "next.js": /\bnext\.?js\b/i,
  angular: /\bangular\b/i,
  vue: /\bvue(\.js)?\b/i,
  "node.js": /\bnode(\.js|js)?\b/i,
  django: /\bdjango\b/i,
  flask: /\bflask\b/i,
  fastapi: /\bfastapi\b/i,
  spring: /\bspring( boot)?\b/i,
  graphql: /\bgraphql\b/i,
  rest: /\brest(ful)?\b(?= *(api|apis|services|interfaces|,))/i,
  aws: /\baws\b|amazon web services/i,
  gcp: /\bgcp\b|google cloud/i,
  azure: /\bazure\b/i,
  docker: /\bdocker\b|\bcontainers?\b/i,
  kubernetes: /\bkubernetes\b|\bk8s\b/i,
  terraform: /\bterraform\b/i,
  linux: /\blinux\b|\bunix\b/i,
  git: /\bgit\b|\bgithub\b|\bgitlab\b/i,
  "ci/cd": /\bci\/cd\b|continuous integration|\bjenkins\b|github actions/i,
  kafka: /\bkafka\b/i,
  spark: /\bspark\b|\bpyspark\b/i,
  airflow: /\bairflow\b/i,
  pytorch: /\bpytorch\b/i,
  tensorflow: /\btensorflow\b/i,
  "machine learning": /\bmachine learning\b|\bml\b/i,
  llm: /\bllms?\b|large language model|\bgenai\b|generative ai/i,
  fhir: /\bfhir\b/i,
  hl7: /\bhl7\b/i,
  pytest: /\bpytest\b/i,
  selenium: /\bselenium\b/i,
  playwright: /\bplaywright\b/i,
  "automated testing": /\b(unit|integration|automated|end-to-end|e2e) test(s|ing)?\b/i,
  "distributed systems": /\bdistributed systems?\b/i,
  "data structures": /\bdata structures\b|\balgorithms\b/i,
  prisma: /\bprisma\b/i,
  "object-oriented programming": /\bobject[- ]oriented\b|\boop\b/i,
};

const ALIASES: Record<string, string> = {
  js: "javascript", ts: "typescript", node: "node.js", nodejs: "node.js", nextjs: "next.js", postgres: "postgresql", golang: "go",
  "c sharp": "c#", ".net": "c#", k8s: "kubernetes", ml: "machine learning", "rest api": "rest", restful: "rest",
};

export function canonicalSkill(s: string): string {
  const k = s.trim().toLowerCase();
  return ALIASES[k] ?? k;
}

export function extractSkills(text: string): string[] {
  const out: string[] = [];
  for (const [name, re] of Object.entries(SKILLS)) if (re.test(text)) out.push(name);
  return out;
}

const PREFERRED_HEAD = /(preferred|nice[- ]to[- ]have|bonus|pluses|plus|desired|good to have|ideally|extra credit)/i;
const REQUIRED_HEAD = /(requirements|required|minimum qualifications|basic qualifications|what you('|’)ll need|you have|must have|qualifications|who you are|what we('|’)re looking for)/i;

/** Split description into required vs preferred text by section headings. Unknown structure => all "required-ish". */
export function splitSections(desc: string): { required: string; preferred: string; structured: boolean } {
  // Put inline headings ("... Requirements: x, y. Nice to have: z.") on their own lines so they are recognized.
  const norm = desc.replace(
    /(^|[.!?;]\s+|\n)\s*((?:minimum |basic |required |preferred |desired |bonus |additional )?(?:qualifications|requirements|nice[- ]to[- ]haves?|bonus points|what you(?:'|’)ll need|you have|preferred)\s*:)\s*/gi,
    "$1\n$2\n",
  );
  const lines = norm.split("\n");
  let mode: "none" | "req" | "pref" = "none";
  let req = "";
  let pref = "";
  let structured = false;
  for (const line of lines) {
    const isHead = line.length < 90 && !/^•/.test(line.trim());
    if (isHead && PREFERRED_HEAD.test(line)) {
      mode = "pref";
      structured = true;
    } else if (isHead && REQUIRED_HEAD.test(line)) {
      mode = "req";
      structured = true;
    } else if (isHead && /^(about|benefits|compensation|perks|what we offer|our (team|company)|equal opportunity|responsibilities|what you('|’)ll do)/i.test(line.trim())) {
      mode = "none";
    }
    if (mode === "pref") pref += line + "\n";
    else if (mode === "req") req += line + "\n";
    // inline "preferred" bullets inside required section
    else if (/^•/.test(line.trim()) && PREFERRED_HEAD.test(line)) pref += line + "\n";
  }
  if (!structured) return { required: desc, preferred: "", structured: false };
  return { required: req, preferred: pref, structured: true };
}

export interface SkillMatch {
  job_skills: string[];
  matched: string[];
  missing_required: string[];
  missing_preferred: string[];
  relevant_projects: { name: string; why: string }[];
  suggestions: string[];
}

export function matchSkills(profile: Profile, title: string, description: string | undefined): SkillMatch {
  const verified = new Set(profile.skills.verified.map(canonicalSkill));
  const text = `${title}\n${description ?? ""}`;
  const jobSkills = extractSkills(text);
  const { required, preferred, structured } = splitSections(description ?? "");
  const reqSkills = new Set(extractSkills(`${title}\n${required}`));
  const prefSkills = new Set(structured ? extractSkills(preferred) : []);
  const matched = jobSkills.filter((s) => verified.has(s));
  const missing_required = [...reqSkills].filter((s) => !verified.has(s) && !prefSkills.has(s));
  const missing_preferred = [...prefSkills].filter((s) => !verified.has(s));

  const lower = text.toLowerCase();
  const relevant_projects: { name: string; why: string }[] = [];
  for (const p of profile.projects) {
    const techHits = p.technologies.map(canonicalSkill).filter((t) => jobSkills.includes(t));
    const domainHits = p.domains.filter((d) => lower.includes(d.toLowerCase().replace(/-/g, " ")) || lower.includes(d.toLowerCase()));
    if (techHits.length + domainHits.length === 0) continue;
    const why = [techHits.length ? `uses ${techHits.slice(0, 4).join(", ")}` : "", domainHits.length ? `domain: ${domainHits.slice(0, 3).join(", ")}` : ""].filter(Boolean).join("; ");
    relevant_projects.push({ name: p.name, why: why + (p.technologies_confirmed ? "" : " (project tech unconfirmed)") });
  }
  relevant_projects.sort((a, b) => b.why.length - a.why.length);

  const suggestions: string[] = [];
  const best = relevant_projects[0]?.name ?? profile.projects[0]?.name;
  for (const gap of missing_required.slice(0, 2)) {
    if (best) suggestions.push(`If you have time later, demonstrate ${gap} in ${best} (e.g. a small feature or tests using it). Don't delay applying for this.`);
  }
  return { job_skills: jobSkills, matched, missing_required, missing_preferred, relevant_projects: relevant_projects.slice(0, 3), suggestions };
}
