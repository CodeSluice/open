"use strict";

/**
 * Local quick-scan rules — the FREE tier of CodeSluice.
 *
 * IMPORTANT (honesty note): this is a lightweight regex approximation of the
 * full 144-vector engine (engine/ in the repo). It covers the same vector ids
 * with cheap checks so local results stay consistent, but it is NOT the full
 * deterministic engine. Use `codesluice scan --key <key> --server <url>` to
 * run the complete 3-phase scan through your gateway.
 *
 * Each rule: { vector, name, test(path, content, language) -> [finding] }
 * finding: { line, severity, flaw, fix }
 */

const SEV = { CRITICAL: "CRITICAL", HIGH: "HIGH", MEDIUM: "MEDIUM", LOW: "LOW" };

function lineOf(content, index) {
  return content.slice(0, index).split("\n").length;
}

function callArguments(content, openParen) {
  const args = [];
  let depth = 1;
  let quote = null;
  let escape = false;
  let start = openParen + 1;
  let index = openParen + 1;
  while (index < content.length) {
    const char = content[index];
    if (quote) {
      if (escape) escape = false;
      else if (char === "\\") escape = true;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) {
        args.push(content.slice(start, index).trim());
        return { args, closed: index };
      }
    } else if (char === "," && depth === 1) {
      args.push(content.slice(start, index).trim());
      start = index + 1;
    }
    index += 1;
  }
  return { args, closed: null };
}

function enclosingBlock(content, position) {
  const start = content.lastIndexOf("{", position);
  if (start === -1) return content;
  let depth = 1;
  let index = start + 1;
  while (index < content.length) {
    if (content[index] === "{") depth += 1;
    else if (content[index] === "}") {
      depth -= 1;
      if (depth === 0) return content.slice(start, index + 1);
    }
    index += 1;
  }
  return content.slice(start);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
    languages: ["python", "javascript", "typescript", "java", "go"],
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
        // Go fmt.Sprintf-built query
        [new RegExp("\\.(?:Query|Exec)\\s*\\(\\s*fmt\\.Sprintf\\(\\s*[\"'`][^\"'`\\n]*" + SQL_KEYWORDS, "gi"), "Go SQL built with fmt.Sprintf", SEV.CRITICAL],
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

  // #18 CORS Wildcard
  {
    vector: 18,
    name: "CORS Wildcard",
    languages: ["python", "javascript", "typescript"],
    test(path, content) {
      const findings = [];
      const credentials = /allow_credentials\s*=\s*True|credentials\s*:\s*true/i.test(content);
      const patterns = [
        /allow_origins\s*=\s*\[\s*["']\*["']\s*\]/g,
        /allow_origin_regex\s*=\s*["']\.\*["']/g,
        /origin\s*:\s*["']\*["']/g,
        /setHeader\(\s*["']access-control-allow-origin["']\s*,\s*["']\*["']/gi,
        /["']access-control-allow-origin["']\s*[:=,]\s*["']\*["']/gi,
      ];
      for (const re of patterns) {
        for (const m of content.matchAll(re)) {
          findings.push({
            line: lineOf(content, m.index),
            severity: credentials ? SEV.CRITICAL : SEV.HIGH,
            flaw: `CORS allows every origin${credentials ? " with credentials enabled" : ""}.`,
            fix: "List exact origins from configuration; never combine a wildcard with credentials.",
          });
        }
      }
      return findings;
    },
  },

  // #16 Cryptographic Decay
  {
    vector: 16,
    name: "Cryptographic Decay",
    languages: ["python", "javascript", "typescript", "java"],
    test(path, content, language) {
      const findings = [];
      const patterns = [];
      if (language === "java") {
        patterns.push(
          [/MessageDigest\.getInstance\s*\(\s*["'](?:MD5|SHA-1)["']/gi, "MessageDigest uses a broken digest (MD5/SHA-1).", SEV.HIGH],
          [/Cipher\.getInstance\s*\(\s*["']AES\/ECB(?:\/[^"']*)?["']/gi, "Cipher uses ECB mode, which leaks plaintext structure.", SEV.CRITICAL],
        );
      } else if (language === "python") {
        patterns.push(
          [/\bhashlib\.(?:md5|sha1)\s*\(/gi, "hashlib uses a broken digest (MD5/SHA-1).", SEV.HIGH],
        );
      } else {
        patterns.push(
          [/createHash\(\s*["'](?:md5|sha1)["']/gi, "createHash uses a broken digest (MD5/SHA-1).", SEV.HIGH],
          [/createCipheriv\(\s*["']aes-[^"']*ecb["']/gi, "createCipheriv uses ECB mode.", SEV.CRITICAL],
          [/createCipher\(\s*["']des-[^"']*["']/gi, "createCipher uses DES.", SEV.CRITICAL],
        );
      }
      for (const [re, flaw, severity] of patterns) {
        for (const m of content.matchAll(re)) {
          findings.push({ line: lineOf(content, m.index), severity, flaw, fix: "Use SHA-256+ for integrity, Argon2id/bcrypt/scrypt for passwords, and AES-GCM or ChaCha20-Poly1305 for encryption." });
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

  // #72 Missing Timeouts (Go HTTP server)
  {
    vector: 72,
    name: "Missing Timeouts",
    languages: ["go"],
    test(path, content) {
      const findings = [];
      for (const m of content.matchAll(/http\.ListenAndServe(?:TLS)?\s*\(/g)) {
        findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "http.ListenAndServe uses the default server with no ReadHeaderTimeout.", fix: "Use http.Server with ReadHeaderTimeout and explicit read/write timeouts." });
      }
      for (const m of content.matchAll(/http\.Server\s*\{([^}]*)\}/gs)) {
        if (!/ReadHeaderTimeout/.test(m[1])) {
          findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "http.Server has no ReadHeaderTimeout; slowloris clients can hold connections open.", fix: "Set ReadHeaderTimeout on the server." });
        }
      }
      return findings;
    },
  },

  // #90 CSRF Protection Disabled
  {
    vector: 90,
    name: "CSRF Protection Disabled",
    languages: ["python", "javascript", "typescript"],
    test(path, content) {
      const findings = [];
      const patterns = [
        /@csrf_exempt\b/g,
        /\bcsrf_exempt\s*\(/gi,
        /WTF_CSRF_ENABLED\s*=\s*False/gi,
        /\bCSRF_ENABLED\s*=\s*False/gi,
        /csrf(?:Protection)?\s*:\s*false/gi,
        /\bcsrf\s*=\s*False/gi,
      ];
      for (const re of patterns) {
        for (const m of content.matchAll(re)) {
          findings.push({
            line: lineOf(content, m.index),
            severity: SEV.HIGH,
            flaw: "CSRF protection is explicitly disabled.",
            fix: "Remove the exemption; exempt only header-authenticated endpoints and document why.",
          });
        }
      }
      return findings;
    },
  },

  // #129 OS Command Injection
  {
    vector: 129,
    name: "OS Command Injection",
    languages: ["python", "javascript", "typescript"],
    test(path, content, language) {
      const findings = [];
      const patterns = [];
      if (language === "python") {
        patterns.push(
          [/subprocess\.(?:run|call|check_call|check_output|Popen)\s*\([^)]*\bshell\s*=\s*True/g, "subprocess runs through a shell."],
          [/\bos\.(?:system|popen)\s*\(/g, "os.system/popen runs through a shell."],
        );
      } else {
        patterns.push(
          [/child_process\.(?:exec|execSync)\s*\(\s*["'][^"']*["']\s*\+/g, "child_process exec runs a concatenated command."],
          [/child_process\.(?:exec|execSync)\s*\(\s*`[^`]*\$\{/g, "child_process exec runs an interpolated command."],
          [/child_process\.(?:spawn|spawnSync)\s*\([^;]*\bshell\s*:\s*true/gs, "child_process spawn runs through a shell."],
        );
      }
      for (const [re, flaw] of patterns) {
        for (const m of content.matchAll(re)) {
          findings.push({ line: lineOf(content, m.index), severity: SEV.CRITICAL, flaw, fix: "Use argument arrays and shell: false; never interpolate user data into a command." });
        }
      }
      return findings;
    },
  },

  // #131 Code Injection via eval/exec
  {
    vector: 131,
    name: "Eval Code Injection",
    languages: ["python", "javascript", "typescript"],
    test(path, content) {
      const findings = [];
      const patterns = [
        /(?<!\.)\b(?:eval|exec)\s*\(\s*(?![)"'`])/g,
        /\bnew\s+Function\s*\(\s*(?![)"'`])/g,
      ];
      for (const re of patterns) {
        for (const m of content.matchAll(re)) {
          findings.push({
            line: lineOf(content, m.index),
            severity: SEV.CRITICAL,
            flaw: "eval/exec/new Function invoked on a non-constant value.",
            fix: "Avoid eval/exec; parse with a safe parser or allow-list. Never evaluate user input.",
          });
        }
      }
      return findings;
    },
  },

  // #133 Unsafe Deserialization
  {
    vector: 133,
    name: "Unsafe Deserialization",
    languages: ["python"],
    test(path, content) {
      const findings = [];
      for (const m of content.matchAll(/\b(?:pickle\.loads|pickle\.load|cPickle\.loads|marshal\.loads)\s*\(\s*(?![)"'])/g)) {
        findings.push({
          line: lineOf(content, m.index),
          severity: SEV.HIGH,
          flaw: "Unsafe deserializer called with a non-constant value.",
          fix: "Use JSON or a secure loader; never deserialize untrusted input with pickle/marshal.",
        });
      }
      return findings;
    },
  },

  // #141 Sensitive Cookie Security Flags (language/framework coverage)
  {
    vector: 141,
    name: "Sensitive Cookie Security Flags",
    languages: ["python", "javascript", "typescript", "java", "go", "php", "csharp"],
    test(path, content, language) {
      const findings = [];
      const patterns = [
        [/\b(?:SESSION_COOKIE_HTTPONLY|CSRF_COOKIE_HTTPONLY)\s*=\s*False\b/gi, "Cookie HttpOnly is disabled."],
        [/\b(?:SESSION_COOKIE_SECURE|CSRF_COOKIE_SECURE)\s*=\s*False\b/gi, "Cookie Secure flag is disabled."],
        [/\bhttpOnly\s*:\s*false\b/gi, "Cookie is set without HttpOnly.", false],
        [/\bsecure\s*:\s*false\b/gi, "Cookie is set without Secure.", true],
        [/\bsetHttpOnly\s*\(\s*false\s*\)/gi, "Cookie HttpOnly is disabled.", false],
        [/\bsetSecure\s*\(\s*false\s*\)/gi, "Cookie Secure flag is disabled.", false],
      ];
      for (const [re, flaw, needsCookie] of patterns) {
        if (needsCookie && !/cookie/i.test(content)) continue;
        for (const m of content.matchAll(re)) {
          findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw, fix: "Set HttpOnly and Secure on session cookies; keep SameSite=Lax unless cross-site use is required." });
        }
      }
      if (language === "php") {
        for (const m of content.matchAll(/\bsetcookie\s*\(/gi)) {
          const { args, closed } = callArguments(content, m.index + m[0].length - 1);
          if (closed === null) continue;
          if (args.length < 7 || args[6].trim().toLowerCase() !== "true") {
            findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "setcookie() does not set HttpOnly.", fix: "Pass true as the 7th argument or use an options array." });
          }
          if (args.length < 6 || args[5].trim().toLowerCase() !== "true") {
            findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "setcookie() does not set Secure.", fix: "Pass true as the 6th argument or use an options array." });
          }
        }
      } else if (language === "csharp") {
        for (const m of content.matchAll(/\.Cookies\.Append\s*\(/gi)) {
          const { args } = callArguments(content, m.index + m[0].length - 1);
          if (args.length === 2) {
            findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "Response.Cookies.Append has no CookieOptions.", fix: "Pass CookieOptions { HttpOnly = true, Secure = true }." });
          }
        }
      } else if (language === "javascript" || language === "typescript") {
        for (const m of content.matchAll(/\b[A-Za-z_$][\w$]*\.cookie\s*\(/gi)) {
          const { args } = callArguments(content, m.index + m[0].length - 1);
          if (args.length === 2) {
            findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "res.cookie() sets no options, so HttpOnly and Secure are unset.", fix: "Pass { httpOnly: true, secure: true }." });
          }
        }
      } else if (language === "java") {
        for (const m of content.matchAll(/\b(\w+)\s*=\s*new\s+Cookie\s*\(/g)) {
          const name = m[1];
          const block = enclosingBlock(content, m.index);
          if (!new RegExp(`\\b${escapeRegExp(name)}\\.setHttpOnly\\s*\\(`).test(block)) {
            findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "Spring Cookie is built without setHttpOnly().", fix: "Call setHttpOnly(true)." });
          }
          if (!new RegExp(`\\b${escapeRegExp(name)}\\.setSecure\\s*\\(`).test(block)) {
            findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw: "Spring Cookie is built without setSecure().", fix: "Call setSecure(true)." });
          }
        }
      }
      return findings;
    },
  },

  // #142 TLS Certificate Verification Disabled
  {
    vector: 142,
    name: "TLS Certificate Verification Disabled",
    languages: ["python", "javascript", "typescript", "java", "go"],
    test(path, content) {
      const findings = [];
      const patterns = [
        [/\bverify\s*=\s*False\b/gi, "TLS certificate verification is disabled."],
        [/\bssl\._create_unverified_context\s*\(/g, "An unverified SSL context is created."],
        [/\brejectUnauthorized\s*[:=]\s*false\b/gi, "Node TLS certificate validation is disabled."],
        [/\bNODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0\b/gi, "The process-wide Node TLS check is disabled."],
        [/\bInsecureSkipVerify\s*:\s*true\b/gi, "Go TLS verification is skipped."],
      ];
      for (const [re, flaw] of patterns) {
        for (const m of content.matchAll(re)) {
          findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw, fix: "Use the system trust store and keep certificate and hostname verification enabled." });
        }
      }
      return findings;
    },
  },

  // #143 Insecure Framework Defaults
  {
    vector: 143,
    name: "Insecure Framework Defaults",
    languages: ["python", "javascript", "typescript"],
    test(path, content) {
      const findings = [];
      const patterns = [
        [/^[ \t]*DEBUG\s*=\s*True\b/gm, "Django/Flask debug mode is enabled."],
        [/\bALLOWED_HOSTS\s*=\s*\[\s*["']\*["']\s*\]/gi, "Django ALLOWED_HOSTS accepts every Host header."],
        [/\bcontentSecurityPolicy\s*:\s*false\b/gi, "The security-header middleware has CSP disabled."],
      ];
      for (const [re, flaw] of patterns) {
        for (const m of content.matchAll(re)) {
          findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw, fix: "Disable debug mode in production, list real hostnames, and keep security headers enabled." });
        }
      }
      return findings;
    },
  },

  // #144 JWT Signature Verification Bypassed
  {
    vector: 144,
    name: "JWT Signature Verification Bypassed",
    languages: ["python", "javascript", "typescript"],
    test(path, content, language) {
      const findings = [];
      const patterns = [
        [/\bjwt\.decode\s*\([^)]*\bverify\s*=\s*False\b/gi, "jwt.decode turns signature verification off.", false],
        [/\bjwt\.decode\s*\([^)]*\)/gi, "jwt.decode parses the payload without verifying the signature.", true],
        [/\bjwt\.verify\s*\([^)]*\bignoreExpiration\s*:\s*true\b/gi, "jwt.verify ignores token expiry.", true],
      ];
      for (const [re, flaw, jsOnly] of patterns) {
        if (jsOnly && language !== "javascript" && language !== "typescript") continue;
        for (const m of content.matchAll(re)) {
          if (flaw.startsWith("jwt.decode parses") && /\bjwt\.verify\s*\(/.test(content)) continue;
          findings.push({ line: lineOf(content, m.index), severity: SEV.HIGH, flaw, fix: "Use the library's verify function with an explicit algorithm allow-list and expiry enforcement." });
        }
      }
      return findings;
    },
  },
];

const BY_VECTOR = new Map(RULES.map((r) => [r.vector, r]));
const LANGS = new Map([
  [".py", "python"], [".js", "javascript"], [".jsx", "javascript"], [".mjs", "javascript"], [".cjs", "javascript"],
  [".ts", "typescript"], [".tsx", "typescript"], [".go", "go"], [".java", "java"], [".php", "php"],
  [".rb", "ruby"], [".cs", "csharp"], [".kt", "kotlin"], [".kts", "kotlin"],
  [".sql", "sql"], [".sh", "shell"], [".yaml", "yaml"], [".yml", "yaml"], [".json", "json"],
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
