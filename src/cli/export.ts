import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../config/load.js";
import { openDb, migrate } from "../db/client.js";
import { flags, loadDotenv } from "./args.js";

/**
 * Interim private interface: writes exports/careerops.csv and a self-contained exports/careerops.html
 * (client-side search/filter, no network). exports/ is gitignored — never publish these files.
 * Usage: npm run export [-- --all] (default: open jobs only)
 */
async function main() {
  loadDotenv();
  const f = flags();
  const db = openDb(typeof f.db === "string" ? f.db : undefined);
  await migrate(db);
  const rows = (
    await db.execute(`SELECT j.id, j.company, j.title, j.category, j.priority, j.score, j.eligibility, j.location_class, j.locations, j.remote_type, j.url,
        j.employer_posted_at, j.upstream_published_at, j.first_seen_at, j.status, j.dup_class, j.compensation, j.assessment, j.baseline, j.notified_at,
        a.status AS app_status, a.applied_at,
        (SELECT group_concat(source_key, ' ') FROM job_sources s WHERE s.job_id = j.id) AS sources
      FROM jobs j LEFT JOIN applications a ON a.job_id = j.id
      ${f.all ? "" : "WHERE j.status IN ('open', 'removed_upstream')"} -- feed-only removals stay visible (feeds rotate rows); status column labels them
      ORDER BY CASE j.priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 WHEN 'P3' THEN 3 ELSE 4 END, j.first_seen_at DESC`)
  ).rows;
  const data = rows.map((r) => {
    const comp = r.compensation ? (JSON.parse(String(r.compensation)) as { min?: number; max?: number; period?: string; kind?: string }) : undefined;
    const a = r.assessment ? (JSON.parse(String(r.assessment)) as { skills_matched?: string[]; skills_missing_required?: string[]; concerns?: string[]; experience?: { min_years?: number } }) : {};
    return {
      id: String(r.id), priority: String(r.priority ?? ""), score: Number(r.score ?? 0), company: String(r.company), title: String(r.title), category: String(r.category),
      eligibility: String(r.eligibility ?? ""), location: (JSON.parse(String(r.locations ?? "[]")) as string[]).slice(0, 3).join("; "), loc_class: String(r.location_class ?? ""),
      remote: String(r.remote_type ?? ""), posted: String(r.employer_posted_at ?? "").slice(0, 10) || "unavailable", first_seen: String(r.first_seen_at).slice(0, 16).replace("T", " "),
      comp: comp?.min && comp?.max ? `${comp.min}-${comp.max}/${comp.period}` : comp?.kind && comp.kind !== "none" ? "posted (no range)" : "unavailable",
      exp: a.experience?.min_years !== undefined ? `${a.experience.min_years}+ yrs` : "not stated",
      matched: (a.skills_matched ?? []).join(", "), gaps: (a.skills_missing_required ?? []).join(", "), concerns: (a.concerns ?? []).slice(0, 2).join("; "),
      status: String(r.status), dup: String(r.dup_class), app: String(r.app_status ?? ""), sources: String(r.sources ?? ""), url: String(r.url),
    };
  });
  const dir = resolve(ROOT, "exports");
  mkdirSync(dir, { recursive: true });
  const cols = Object.keys(data[0] ?? { id: "" });
  const csvEsc = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
  writeFileSync(resolve(dir, "careerops.csv"), [cols.join(","), ...data.map((d) => cols.map((c) => csvEsc((d as Record<string, unknown>)[c])).join(","))].join("\n"));
  // JSON embedded safely in HTML: escape '<' so job text can never close the script tag.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  writeFileSync(resolve(dir, "careerops.html"), HTML.replace("__DATA__", json).replace("__GENERATED__", new Date().toISOString()));
  console.log(`Exported ${data.length} jobs -> exports/careerops.csv, exports/careerops.html (private; gitignored)`);
  db.close();
}

const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>CareerOps export</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>body{font:13px system-ui,sans-serif;margin:16px;color:#222}input,select{font:inherit;padding:4px;margin-right:6px}table{border-collapse:collapse;width:100%;margin-top:10px}
th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}th{position:sticky;top:0;background:#f6f6f6;cursor:pointer}
.P0{color:#c62828;font-weight:700}.P1{color:#ef6c00;font-weight:700}.P2{color:#1565c0}.small{color:#666;font-size:11px}</style></head><body>
<h2>CareerOps — private export</h2><div class="small">Generated __GENERATED__. Local file; job text is untrusted external content.</div>
<div style="margin-top:8px"><input id="q" placeholder="search company / title / skills" size="36">
<select id="pri"><option value="">all priorities</option><option>P0</option><option>P1</option><option>P2</option><option>P3</option><option>Excluded</option></select>
<select id="cat"><option value="">all categories</option><option value="big_tech">Big Tech</option><option value="fintech">FinTech</option><option value="healthtech">HealthTech</option><option value="startups">Startups</option><option value="other_tech">Other Tech</option></select>
<select id="elig"><option value="">any eligibility</option><option>eligible</option><option>likely_eligible</option><option>stretch</option><option>uncertain</option><option>ineligible</option></select>
<select id="loc"><option value="">any location</option><option value="nyc">NYC</option><option value="nj">NJ</option><option value="remote_us">Remote US</option><option value="us">Other US</option></select>
<span id="n"></span></div><table><thead><tr id="h"></tr></thead><tbody id="b"></tbody></table>
<script>const D=__DATA__;const C=["priority","score","company","title","category","eligibility","location","posted","first_seen","comp","exp","matched","gaps","concerns","app","sources"];
let sortK="score",dir=-1;const $=id=>document.getElementById(id);
$("h").innerHTML=C.map(c=>"<th data-k='"+c+"'>"+c+"</th>").join("");document.querySelectorAll("th").forEach(t=>t.onclick=()=>{dir=sortK===t.dataset.k?-dir:-1;sortK=t.dataset.k;draw()});
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function draw(){const q=$("q").value.toLowerCase(),p=$("pri").value,c=$("cat").value,e=$("elig").value,l=$("loc").value;
const r=D.filter(d=>(!p||d.priority===p)&&(!c||d.category===c)&&(!e||d.eligibility===e)&&(!l||d.loc_class===l)&&(!q||(d.company+" "+d.title+" "+d.matched+" "+d.gaps).toLowerCase().includes(q)))
.sort((a,b)=>(a[sortK]>b[sortK]?1:a[sortK]<b[sortK]?-1:0)*dir);$("n").textContent=r.length+" jobs";
$("b").innerHTML=r.slice(0,3000).map(d=>"<tr>"+C.map(k=>k==="title"&&/^https:\\/\\//.test(d.url)?"<td><a href='"+esc(d.url)+"' target=_blank rel=noopener>"+esc(d.title)+"</a><div class=small>"+esc(d.id)+"</div></td>":"<td class='"+(k==="priority"?esc(d.priority):"")+"'>"+esc(d[k])+"</td>").join("")+"</tr>").join("")}
["q","pri","cat","elig","loc"].forEach(i=>$(i).oninput=draw);draw();</script></body></html>`;

main();
