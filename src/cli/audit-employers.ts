import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import YAML from "yaml";
import { ROOT } from "../config/load.js";
import { configureHttp, Semaphore } from "../core/http.js";
import { verifyIdentity } from "../core/discovery.js";

/**
 * Identity audit for verified employer boards. A 200 response is NOT enough: the board must belong to the named employer.
 *  - Greenhouse: board `name` from /v1/boards/{token} must match the employer name.
 *  - SmartRecruiters: postings' company.name must match.
 *  - Ashby / Lever (no org name in API): the full employer name must appear in job text of >= 2 postings
 *    (or 1 posting for boards with a single listing).
 * Mismatches are demoted to `ats: none` with an explanatory note (never silently monitored).
 * Usage: npm run audit:employers [-- --write]
 */

type Emp = { name: string; ats: string; token?: string; coverage_note?: string; [k: string]: unknown };

async function main() {
  configureHttp({ "boards-api.greenhouse.io": 8, "api.lever.co": 4, "api.ashbyhq.com": 4, "api.smartrecruiters.com": 4 }, 4, 16);
  const path = resolve(ROOT, "config/employers.yaml");
  const raw = readFileSync(path, "utf8");
  const header = raw.split("\n").filter((l) => l.startsWith("#")).join("\n");
  const doc = YAML.parse(raw) as { employers: Emp[] };
  const sem = new Semaphore(12);
  const failed: { e: Emp; ev: string }[] = [];
  let passed = 0;
  await Promise.all(
    doc.employers.filter((e) => e.ats !== "none").map((e) =>
      sem.run(async () => {
        const r = await verifyIdentity(e);
        if (r.ok) passed++;
        else failed.push({ e, ev: r.evidence });
      }),
    ),
  );
  for (const f of failed.sort((a, b) => a.e.name.localeCompare(b.e.name))) console.log(`MISMATCH ${f.e.name} = ${f.e.ats}:${f.e.token} — ${f.ev}`);
  console.log(JSON.stringify({ passed, mismatched: failed.length }));
  if (process.argv.includes("--write")) {
    for (const f of failed) {
      f.e.coverage_note = `identity audit failed for ${f.e.ats}:${f.e.token} (${f.ev}); not monitored directly — verify manually`;
      f.e.ats = "none";
      delete f.e.token;
    }
    writeFileSync(path, header + "\n" + YAML.stringify(doc, { lineWidth: 200 }));
  }
}

main();
