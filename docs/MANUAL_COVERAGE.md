# Manual coverage (not monitored directly)

These 300 watchlist employers have **no permitted public job API** that CareerOps could verify (Workday/custom sites,
bot protection, or an identity mismatch). They may still appear via the licensed feeds, but **coverage is not guaranteed**.
Generated from `config/employers.yaml` — regenerate after `npm run verify:employers`.

## Recommended: native job alerts (free, set up once, run by the employer/platform)
1. **Employer career sites** (best for Workday/custom sites): open the company's official careers page (search
   "<company> careers" and confirm the domain is the company's own), filter to *United States*, *Entry level / University /
   Early career*, *Software/Engineering*, then use **"Create job alert" / "Get notified"** with your email.
   High-priority ones first (top of the table).
2. **LinkedIn Jobs**: search "software engineer" + Experience level *Entry level/Internship* + location *New York* and
   *United States (Remote)* → toggle **Set alert** (daily or instantly). Repeat for "data engineer", "QA engineer", etc.
3. **Indeed / Built In NYC / Wellfound / Handshake / HiringCafe**: create saved searches with email alerts the same way.
4. Forward these alert emails to a dedicated mail folder; CareerOps does not read your email.

## Alternative opportunities not monitored automatically
See `manual:` in `config/opportunities.yaml` (NIH IRTA postbac — 403 to automated requests; Google and IBM
apprenticeship pages moved/disallowed; Devpost — no permitted API, use its email alerts; Handshake/campus career fairs —
login required; Tech:NYC events — page not found). Check these by hand or with `/careerops-opportunities`.

## Employers
| Employer | Categories | Priority | Why manual |
|---|---|---|---|
| Addepar | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Amazon | Big Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| American Express | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Apple | Big Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Arcesium | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Balyasny | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Bank of America | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Better | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Bilt Rewards | FinTech, Startups | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| BlackRock | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Bloomberg | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Capital One | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Cedar | HealthTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Chainalysis | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Citadel | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Citadel Securities | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Citi | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Cityblock Health | HealthTech, Startups | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Codecademy | Startups | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Compass | Other Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Current | FinTech, Startups | high | identity audit 2026-12-09: board belongs to 'Current' digital agency, not Current (fintech); not monitored directly |
| D. E. Shaw | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Equitable | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Etsy | Big Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Goldman Sachs | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Google | Big Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Guardian Life | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Hebbia | Startups | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Hugging Face | Startups | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| JPMorgan Chase | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Latch | Other Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| MarketAxess | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Melio | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Memorial Sloan Kettering | HealthTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Meta | Big Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Microsoft | Big Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| MoneyLion | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Moody's | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Morgan Stanley | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Mount Sinai | HealthTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| MSCI | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| New York Life | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Noom | HealthTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Northwell Health | HealthTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| NVIDIA | Big Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| NYU Langone | HealthTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Paige | HealthTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Particle Health | HealthTech, Startups | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| S&P Global | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Spring Health | HealthTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Sprinklr | Other Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Stash | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Thirty Madison | HealthTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Tradeweb | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Two Sigma | FinTech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Uber | Big Tech | high | identity audit 2026-12-09: SmartRecruiters company name did not match Uber; not monitored directly |
| Vimeo | Other Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Warby Parker | Other Tech | high | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| 23andMe | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Abnormal Security | Other Tech | normal | identity audit 2026-12-09: board returned HTTP 404 on re-check; not monitored directly |
| Accenture | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Activision Blizzard | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Adobe | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Aetna | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| AIG | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Akamai | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Allstate | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Alto Pharmacy | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| AMD | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Applied Intuition | Big Tech, Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Arctic Wolf | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Arrowstreet Capital | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| AT&T | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| athenahealth | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Atlassian | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Autodesk | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| AvidXchange | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| BAE Systems | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Best Buy | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Boeing | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Bolt | FinTech, Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Booking.com | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Booz Allen Hamilton | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Boston Scientific | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Box | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Bright Health | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Brightline | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Broadcom | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Broadridge | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Cadence | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Capgemini | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Carbon Health | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Cash App | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Cboe | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Charter Communications | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Checkout.com | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Chegg | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Chewy | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Chicago Trading Company | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Chubb | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Cigna | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Cisco | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Clarifai | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Clearwater Analytics | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| CME Group | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Coforma | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Color | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Comcast | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Confluent | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Costco | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| CrowdStrike | Big Tech, Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Cursor | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| CVS Health | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| DataRobot | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Datavant | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| dbt Labs | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Dell Technologies | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Deloitte | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Delta Air Lines | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| DigitalOcean | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Disney | Other Tech | normal | board(s) found but could not confirm they belong to Disney: greenhouse:disney |
| DraftKings | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Electronic Arts | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Elevance Health | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Enfusion | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| EPAM | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Epic | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Epicor | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Estee Lauder | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Expedia | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| FactSet | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Fidelity | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| FIS | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Fiserv | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Fly.io | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Ford | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Fox | Other Tech | normal | identity audit 2026-12-09: board belongs to Fox Creek Veterinary Hospital; not monitored directly |
| Front | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Gap | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| GE Aerospace | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| GE HealthCare | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| General Dynamics | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| General Motors | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Globant | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Grail | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Grammarly | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Groq | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Grubhub | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Guardant Health | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| HashiCorp | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Headlands Technologies | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Headspace | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Hilton | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Hippo | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Hippocratic AI | HealthTech, Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Home Depot | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Honeywell | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| HubSpot | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Hudson Bay Capital | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Humana | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| IBM | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Increase | FinTech, Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Infor | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Intel | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Intercontinental Exchange | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Intuit | Big Tech, FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Intuitive Surgical | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Ion Group | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Ironclad | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Jack Henry | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Jasper | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| JetBlue | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Johnson & Johnson | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Juniper Networks | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Kroger | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Kyruus | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| L'Oreal | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| L3Harris | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Leidos | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Liberty Mutual | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| LinkedIn | Big Tech | normal | board(s) found but could not confirm they belong to LinkedIn: lever:linkedin |
| Lockheed Martin | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Lowe's | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| LSEG | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Lucid | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Macy's | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Marqeta | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Marriott | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| MassMutual | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Mastercard | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Maven Securities | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Medable | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Medtronic | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| MetLife | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Micron | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Millennium | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Mistral AI | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| MITRE | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Moderna | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Monday.com | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Morningstar | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Navan | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| NBCUniversal | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Netflix | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Next Insurance | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Nike | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Northrop Grumman | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Old Mission | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Optum | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Oracle | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Oura | HealthTech | normal | board(s) found but could not confirm they belong to Oura: greenhouse:oura |
| Palo Alto Networks | Big Tech, Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Paramount | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| PayPal | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| PepsiCo | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Peraton | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Pfizer | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Philips | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Phreesia | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Postman | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Progressive | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Prudential | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Qualcomm | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Radix Trading | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Ralph Lauren | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Rebellion Defense | Other Tech, Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Red Hat | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Regeneron | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Retool | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Revolut | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Rippling | Big Tech, Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Rivian | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Root Insurance | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| RTX | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Runway Financial | FinTech, Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| SAIC | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Salesforce | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| SAP | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Segment | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| ServiceNow | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Shopify | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Siemens | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Siemens Healthineers | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Skylight | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Slalom | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Snap | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Splunk | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Spotify | Big Tech | normal | identity audit 2026-12-09: Lever board returned 0 postings; Spotify's own careers site is not a public API; not monitored directly |
| Square | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| SS&C | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| State Farm | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Stord | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Stytch | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Susquehanna | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Synopsys | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| T-Mobile | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Tapestry | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Target | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Teladoc | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Tempus | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Tesla | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Texas Instruments | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Tipalti | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Tome | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Travelers | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Truepill | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Truss | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Tyler Technologies | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Unilever | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| United Airlines | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| UnitedHealth Group | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Unity | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Varo | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Verizon | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Visa | FinTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Viz.ai | HealthTech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| VMware | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Walmart | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Warner Bros. Discovery | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Weights & Biases | Startups | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Wise | FinTech | normal | identity audit 2026-12-09: board belongs to Wise Benefits (Horace Mann), not Wise (fintech); not monitored directly |
| Workday | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Yelp | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Zillow | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Zoom | Big Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Zynga | Other Tech | normal | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Bloomberg Industry | FinTech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Census | Startups | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Conde Nast | Other Tech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| DigitalOcean NYC | Other Tech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Dotdash Meredith | Other Tech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Indeed | Big Tech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Loom | Startups | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Noom NYC | HealthTech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Olive | HealthTech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Pager | Startups | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Siemens EDA | Other Tech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Turso | Startups | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| Unity Technologies | Other Tech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
| US Digital Response | Other Tech | low | No public Greenhouse/Ashby/Lever/SmartRecruiters board found (likely Workday, custom, or HTML-only careers site) |
