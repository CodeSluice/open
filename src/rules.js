"use strict";

/**
 * Local quick-scan rules — the FREE tier of VibeGuardGate.
 *
 * IMPORTANT (honesty note): this is a lightweight regex approximation of the
 * full 140-vector engine (engine/ in the repo). It covers the same vector ids
 * with cheap checks so local results stay consistent, but it is NOT the full
 * deterministic engine. Use `vibeguardgate scan --key <key> --server <url>` to
 * run the complete 3-phase scan through your gateway.
 *
 * Each rule: { vector, name, test(path, content, language) -> [finding] }
 * finding: { line, severity, flaw, fix }
 */

const SEV = { CRITICAL: "CRITICAL", HIGH: "HIGH", MEDIUM: "MEDIUM", LOW: "LOW" };

function lineOf(content, index) {
  return content.slice(0, index).split("\n").length;
}

/** Strip SQL comments so comment prose can't trigger/leak detections. */
function stripSqlComments(content) {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ");
}

// A bare keyword is not SQL: `f"Write a friendly update about order {id}"` matched "update" in prose.
// These are statement shapes, which is the least a scanner may assume before calling something a query.
// Note the double backslashes: in a JS string `\b` is a backspace character, not a regex word boundary.
const SQL_KEYWORDS =
  "(?:SELECT[^\"'\\n]*\\bFROM|INSERT\\s+INTO|UPDATE\\s+\\w+\\s+SET|DELETE\\s+FROM|MERGE\\s+INTO" +
  "|INSERT\\s+[^\"'\\n]*\\bVALUES)";

const RULES = [
  // #10 Type Safety Collapse (TypeScript)
  {
    vector: 10,
    name: "Type Safety Collapse",
    languages: ["typescript"],
    test(path, content) {
      const findings = [];
      for (const m of content.matchAll(/:\s*any\b|\bas\s*any\b/g)) {
        findings.push({ line: lineOf(content, m.index), severity: SEV.MEDIUM, flaw: "`any` type used, bypassing compiler type guards.", fix: "Replace `any` with a precise type or `unknown` + narrowing." });
      }
      return findings;
    },
  },

  // #11 Leaked API Keys
  {
    vector: 11,
    name: "Leaked API Keys",
    languages: ["python", "javascript", "typescript", "go", "shell", "sql", "yaml", "json"],
    test(path, content) {
      const findings = [];
      const patterns = [
        [/sk-ant-[A-Za-z0-9_-]{20,}/g, "Anthropic API key", SEV.CRITICAL],
        [/(?<![A-Za-z0-9])sk-[A-Za-z0-9]{20,}/g, "OpenAI API key", SEV.CRITICAL],
        [/AKIA[0-9A-Z]{16}/g, "AWS access key", SEV.CRITICAL],
        [/AIza[0-9A-Za-z_-]{30,}/g, "Google API key", SEV.CRITICAL],
        [/ghp_[A-Za-z0-9]{30,}/g, "GitHub personal access token", SEV.CRITICAL],
        [/-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/g, "private key material", SEV.CRITICAL],
      ];
      for (const [re, label, severity] of patterns) {
        for (const m of content.matchAll(re)) {
          findings.push({ line: lineOf(content, m.index), severity, flaw: `Hardcoded ${label} found in committed source.`, fix: "Move the secret to environment variables / a secrets manager and rotate the exposed value." });
        }
      }
      const generic = /\b(?:api[_-]?key|secret|token|password)\s*[:=]\s*["'][^"'\s]{8,}["']/gi;
      for (const m of content.matchAll(generic)) {
        findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "Secret-like literal assigned in code instead of an environment lookup.", fix: "Read the value from process.env / os.environ at runtime." });
      }
      return findings;
    },
  },

  // #13 Injection Blindspots (SQL via interpolation)
  {
    vector: 13,
    name: "Injection Blindspots",
    languages: ["python", "javascript", "typescript"],
    test(path, content) {
      const findings = [];
      const patterns = [
        // Python f-string with interpolation
        [new RegExp(`f["'][^"'\\n]*${SQL_KEYWORDS}[^"'\\n]*\\{`, "gi"), "f-string SQL with interpolated value", SEV.CRITICAL],
        // String concatenation with SQL
        [new RegExp(`["'][^"'\\n]*${SQL_KEYWORDS}[^"'\\n]*["']\\s*\\+`, "gi"), "SQL built by string concatenation", SEV.CRITICAL],
        // %-formatting with a tuple/dict
        [new RegExp(`["'][^"'\\n]*${SQL_KEYWORDS}[^"'\\n]*\\s*%\\s*\\(`, "gi"), "SQL built by %-formatting", SEV.CRITICAL],
        // JS template literal interpolation
        [new RegExp("`[^`\\n]*" + SQL_KEYWORDS + "[^`\\n]*\\$\\{", "gi"), "SQL template literal with interpolation", SEV.CRITICAL],
      ];
      for (const [re, flaw, severity] of patterns) {
        for (const m of content.matchAll(re)) {
          findings.push({ line: lineOf(content, m.index), severity, flaw, fix: "Use parameterized queries (?, :name) or an ORM — never interpolate user input." });
        }
      }
      return findings;
    },
  },

  // #14 Broken Access Control (Python routes without auth dependency)
  {
    vector: 14,
    name: "Broken Access Control",
    languages: ["python"],
    test(path, content) {
      const findings = [];
      const hasAuth = /\bDepends\s*\(/g.test(content);
      const routes = [...content.matchAll(/@\w+\.(?:get|post|put|delete|patch)\(["']([^"']*)["']\)[^\n]*\n\s*def\s+(\w+)\s*\(([^)]*)\)/gi)];
      if (routes.length === 0) return findings;
      if (!hasAuth) {
        return [{ line: lineOf(content, routes[0].index), severity: SEV.CRITICAL, flaw: `Module defines ${routes.length} API route(s) with NO auth dependency at all.`, fix: "Require an auth dependency (e.g. `user = Depends(get_current_user)`) on every protected route." }];
      }
      for (const r of routes) {
        const [full, path, name, args] = r;
        const isPublic = /login|register|health|callback|webhook/i.test(path) || /login|register|health/i.test(name);
        if (isPublic) continue;
        if (!args.includes("Depends")) {
          findings.push({ line: lineOf(content, r.index), severity: SEV.HIGH, flaw: `Route \`${path}\` lacks an auth dependency while other routes in the module are protected.`, fix: "Add `user = Depends(get_current_user)` to this handler." });
        }
      }
      return findings;
    },
  },

  // #21 N+1 Query Explosion (DB call inside a loop)
  {
    vector: 21,
    name: "N+1 Query Explosion",
    languages: ["python", "javascript", "typescript"],
    test(path, content) {
      const findings = [];
      const ioCall = /\b(?:execute|executemany|fetchall|fetchone|fetchmany|query|find_one|find_by|commit)\s*\(/;
      const patterns = [
        // Python: `for ...:` — scan the indented body for any DB call
        [
          new RegExp("\\bfor\\b[^\\n]*:\\n((?:\\s{4,}[^\\n]*\\n){1,60})", "gi"),
          (body) => ioCall.test(body),
        ],
        // JS: for/while/forEach/map with DB/fetch call
        [
          new RegExp("(?:for\\s*\\([^)]*\\)\\s*\\{|\\bforEach\\s*\\(|\\bmap\\s*\\().{0,200}?\\.(?:execute|query|find|fetch|create)\\s*\\(", "gis"),
          () => true,
        ],
      ];
      for (const [re, predicate] of patterns) {
        for (const m of content.matchAll(re)) {
          if (predicate(m[1] || "")) {
            findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "Possible N+1: DB/API call inside a loop (per-iteration round-trip).", fix: "Batch the operation (e.g. `WHERE id IN (...)` / bulk create) outside the loop." });
          }
        }
      }
      return findings;
    },
  },

  // #25 Unbounded Compute Loops
  {
    vector: 25,
    name: "Unbounded Compute Loops",
    languages: ["python", "javascript", "typescript"],
    test(path, content) {
      const findings = [];
      const patterns = [
        // JS while(true) without break in block
        [/\bwhile\s*\(\s*(?:true|1)\s*\)\s*\{([^}]*)\}/gi, (block) => !/\bbreak\b/.test(block)],
        // Python while True: without break in indented body
        [/\bwhile\s*(?:True|1)\s*:\n((?:\s{4,}[^\n]*\n)*)/gi, (block) => !/\bbreak\b/.test(block)],
      ];
      for (const [re, isUnbounded] of patterns) {
        for (const m of content.matchAll(re)) {
          if (isUnbounded(m[1] || "")) {
            findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "Unbounded loop with no `break` — infinite compute risk.", fix: "Add an explicit break condition / max-iteration guard." });
          }
        }
      }
      return findings;
    },
  },

  // #38 Logging Black Hole (Python except: pass)
  {
    vector: 38,
    name: "Logging Black Hole",
    languages: ["python"],
    test(path, content) {
      const findings = [];
      for (const m of content.matchAll(/except[^:]*:\s*\n\s*pass/g)) {
        findings.push({ line: lineOf(content, m.index), severity: SEV.CRITICAL, flaw: "`except: pass` silently swallows errors — logging black hole.", fix: "Catch specific exceptions, log them, and handle or re-raise." });
      }
      return findings;
    },
  },

  // #61 No Referential Integrity (SQL)
  {
    vector: 61,
    name: "No Referential Integrity",
    languages: ["sql"],
    test(path, content) {
      const findings = [];
      const code = stripSqlComments(content);
      const hasFk = /\breferences\b|\bforeign\s+key\b/i.test(code);
      if (!hasFk) return findings;
      const tables = code.split(";");
      for (const stmt of tables) {
        const tm = stmt.match(/create\s+table\s+(?:if\s+not\s+exists\s+)?([\w."]+)/i);
        if (!tm) continue;
        if (/\breferences\b|\bforeign\s+key\b/i.test(stmt)) continue;
        const cols = [...new Set(stmt.matchAll(/\b(\w+_id)\b/gi))].map((m) => m[1]);
        if (cols.length) {
          findings.push({ line: lineOf(content, stmt.indexOf("create")), severity: SEV.HIGH, flaw: `Table \`${tm[1]}\` defines FK-looking column(s) ${cols.join(", ")} but no REFERENCES/FOREIGN KEY — orphaned rows risk.`, fix: "Add FOREIGN KEY constraints (and a soft-delete strategy) to preserve referential integrity." });
        }
      }
      return findings;
    },
  },

  // #67 Hard Deletes by Default (SQL)
  {
    vector: 67,
    name: "Hard Deletes by Default",
    languages: ["sql"],
    test(path, content) {
      const code = stripSqlComments(content);
      if (/\b(deleted_at|is_deleted|soft_delete|trashed_at|deleted\b)/i.test(code)) return [];
      const findings = [];
      for (const m of code.matchAll(/\bdelete\s+from\b/gi)) {
        findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "Hard `DELETE FROM` with no soft-delete column in the schema — irreversible data loss.", fix: "Prefer soft deletes (deleted_at/is_deleted) or at minimum a tombstone/audit row." });
      }
      return findings;
    },
  },

  // #69 Exhaustive Data Polling
  {
    vector: 69,
    name: "Exhaustive Data Polling",
    languages: ["javascript", "typescript"],
    test(path, content) {
      const findings = [];
      for (const m of content.matchAll(/\b(setInterval|setTimeout)\s*\(/g)) {
        const window = content.slice(m.index, m.index + 400);
        if (/\b(fetch\s*\(|axios\s*\.|XMLHttpRequest|\.get\s*\(|\.post\s*\()/.test(window)) {
          findings.push({ line: lineOf(content, m.index), severity: SEV.MEDIUM, flaw: "`setInterval`/`setTimeout` callback performs network I/O — exhaustive polling loop.", fix: "Use WebSockets / Server-Sent Events / push instead of polling." });
        }
      }
      return findings;
    },
  },

  // #71 Missing Rate Limiters
  {
    vector: 71,
    name: "Missing Rate Limiters",
    languages: ["python"],
    test(path, content) {
      const routes = [...content.matchAll(/@\w+\.(?:get|post|put|delete|patch)\(["']/gi)];
      if (routes.length === 0) return [];
      if (/\blimiter\b|\brate_limit|throttle/i.test(content)) return [];
      return [{ line: lineOf(content, routes[0].index), severity: SEV.HIGH, flaw: `Module exposes ${routes.length} route(s) with no rate limiting — open to scraping/DDoS/bill run-up.`, fix: "Add a rate limiter (e.g. slowapi @limiter.limit('100/minute')) to every public route." }];
    },
  },

  // #75 Brittle JSON Parsing
  {
    vector: 75,
    name: "Brittle JSON Parsing",
    languages: ["python", "javascript", "typescript"],
    test(path, content) {
      const findings = [];
      // String.raw keeps the source text escaped so the engine's own #75 rule
      // doesn't flag this pattern definition as a finding (self-match).
      const jsonSub = new RegExp(String.raw`\.json\(\)\s*\[`, "g");
      for (const m of content.matchAll(jsonSub)) {
        findings.push({ line: lineOf(content, m.index), severity: SEV.MEDIUM, flaw: "Direct subscript on a parsed JSON response — crashes if the API changes shape.", fix: "Use defensive access (`data?.key` / `.get(\"key\")`) and validate the shape." });
      }
      return findings;
    },
  },

  // #82 JWT / Secret literals
  {
    vector: 82,
    name: "JWT Secrets Extracted",
    languages: ["python", "javascript", "typescript", "go"],
    test(path, content) {
      const findings = [];
      // `[^"']` spans newlines, so a value could run across statements and grab an unrelated closing quote.
      // A credential is a single-line literal, never a concatenation.
      const re = /\b(?:secret|jwt|signing|token|api[_-]?key|password|auth)[a-z0-9_]*\s*[:=]\s*["'][^"'\n]{6,}["']/gi;
      for (const m of content.matchAll(re)) {
        const name = m[0].split(/[:=]/)[0].trim();
        const value = m[0].split(/[:=]/).slice(1).join("=").trim().replace(/["']/g, "");
        if (/_?(type|name|url)$/i.test(name)) continue; // token_type, base_url … not secrets
        if (/^https?:\/\//i.test(value)) continue; // URLs are not credentials
        if (/\+/.test(value)) continue; // `"prefix" + generated` is assembled at runtime, not hardcoded
        findings.push({ line: lineOf(content, m.index), severity: SEV.CRITICAL, flaw: `Hardcoded value assigned to \`${name}\` — weak/extractable secret.`, fix: "Load from environment (os.getenv / process.env) with a strong generated value; rotate if exposed." });
      }
      return findings;
    },
  },
];

const BY_VECTOR = new Map(RULES.map((r) => [r.vector, r]));
const LANGS = new Map([
  [".py", "python"], [".js", "javascript"], [".jsx", "javascript"], [".mjs", "javascript"], [".cjs", "javascript"],
  [".ts", "typescript"], [".tsx", "typescript"], [".go", "go"], [".sql", "sql"], [".sh", "shell"],
  [".yaml", "yaml"], [".yml", "yaml"], [".json", "json"],
]);

const SKIP_DIRS = new Set([".git", "node_modules", "venv", ".venv", "env", "__pycache__", ".pytest_cache", ".ruff_cache", "dist", "build", ".next", "coverage", "tests", ".idea", ".vscode"]);
const SKIP_FILES = new Set([".env", ".env.example", ".gitignore", "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "requirements.txt", "go.sum", "Cargo.lock"]);

// Build-output directories matched by PATTERN, not exact name. Bundlers emit
// `dist-desktop`, `frontend-dist`, ... and a single such tree can otherwise
// dominate a whole report (mirrors engine/src/engine/classifier.py).
const SKIP_DIR_PATTERNS = [
  /^(?:dist|build|out|output|coverage|vendor|third[_-]?party|__generated__)(?:[-_.].*)?$/i,
  /.*[-_.]dist$/i,
];

// A minified bundle is a handful of enormous lines; authored source is not.
const GENERATED_LINE_LENGTH = 2000;

function isSkippedDir(name) {
  return SKIP_DIRS.has(name) || SKIP_DIR_PATTERNS.some((re) => re.test(name));
}

function isGeneratedContent(content) {
  return content.split("\n").some((line) => line.length > GENERATED_LINE_LENGTH);
}

module.exports = {
  RULES, BY_VECTOR, LANGS, SKIP_DIRS, SKIP_FILES, SKIP_DIR_PATTERNS,
  isSkippedDir, isGeneratedContent, lineOf,
};
