// Guard: dokumentasi tidak boleh memuat tarif/paket lama (lihat /docs/pricing).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const PRICING_URL = "https://developers.papertobillion.com/docs/pricing";

const FREE =
  "(gratis|free|(?<![\\d.,])0\\s*kredit|(?<![\\d.,])0\\s*credits?|免費|免费|無料|무료|(?<![\\d.,])0\\s*(クレジット|크레딧|點|点))";
const SEP = "[^\\n;.。、，,]";
const STALE: [string, RegExp][] = [
  ["304 gratis", new RegExp(`\\b304\\b${SEP}{0,60}${FREE}`, "i")],
  ["304 gratis", new RegExp(`${FREE}${SEP}{0,40}\\b304\\b`, "i")],
  ["304 tidak ditagih", /\b304\b[^\n]{0,30}(tidak dipotong|tidak ditagih|not charged|not billed)/i],
  [
    "paket lama Dev/Pro",
    /\b(Dev|Pro)\s+\d|(^|[^\p{L}])(paket|plan|プラン|플랜|方案|計劃|计划)\s+(Dev|Pro)\b|\b(Dev|Pro)\s+(plan|paket|プラン|플랜|方案)/iu,
  ],
  ["Rp180", /Rp\s?180\b/],
  ["Rp600.000 lama", /(?<!150\.000 · )Rp\s?600\.000/],
  ["1.800.000", /1\.800\.000/],
  ["1 kredit per 1.000 trade", /\b1\s+(kredit|credits?)\s+per\s+1[.,]000\s+trade/i],
  ["EOD 1 kredit", /\bEOD\b[^\n\d]{0,40}(?<![\d.,])1\s*(kredit|credits?|クレジット|크레딧|點|点)/i],
];

function walk(dir: string): string[] {
  let out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    out = statSync(p).isDirectory() ? out.concat(walk(p)) : out.concat(p);
  }
  return out;
}

function docFiles(): string[] {
  const files = readdirSync(ROOT)
    .filter((f) => /^README.*\.md$/.test(f))
    .map((f) => join(ROOT, f));
  for (const d of ["docs", "examples", "spec"]) {
    try {
      files.push(...walk(join(ROOT, d)));
    } catch {
      // folder tidak ada
    }
  }
  return files;
}

function scan(text: string): string[] {
  const hits: string[] = [];
  text.split("\n").forEach((line, i) => {
    for (const [name, re] of STALE) {
      const m = re.exec(line);
      if (m) hits.push(`${i + 1}: [${name}] ${m[0].slice(0, 80)}`);
    }
  });
  return hits;
}

describe("docs pricing guard", () => {
  it("tidak ada tarif/paket lama di README, docs, examples, spec", () => {
    const bad = docFiles().flatMap((f) => scan(readFileSync(f, "utf8")).map((h) => `${relative(ROOT, f)}:${h}`));
    expect(bad).toEqual([]);
  });

  it("setiap README menautkan halaman pricing", () => {
    const readmes = readdirSync(ROOT).filter((f) => /^README.*\.md$/.test(f));
    expect(readmes.length).toBeGreaterThanOrEqual(6);
    const missing = readmes.filter((f) => !readFileSync(join(ROOT, f), "utf8").includes(PRICING_URL));
    expect(missing).toEqual([]);
  });

  it.each([
    "Dev 25",
    "paket Pro",
    "Pro plan",
    "Rp180/kredit",
    "Rp600.000",
    "1.800.000",
    "respons 304 gratis",
    "304 responses are free",
    "304 tidak dipotong",
    "EOD 1 kredit",
    "1 kredit per 1.000 trade",
  ])("mendeteksi %s", (t) => expect(scan(t).length).toBeGreaterThan(0));

  it.each([
    "Production Developer provider",
    "`/market/eod` 10 kredit per halaman",
    "0 untuk akun gratis dan error; 304 ditagih seperti respons penuh",
    "150.000 · Rp600.000",
    "Business 60.000 credits",
  ])("mengizinkan %s", (t) => expect(scan(t)).toEqual([]));
});
