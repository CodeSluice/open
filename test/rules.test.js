// Per-rule tests: every one of the 24 quick-scan rules must fire on a minimal
// trigger snippet — a broken regex would otherwise ship silently (the dirty-
// fixture test only asserts 6 of them).
const assert = require("node:assert");
const { test } = require("node:test");
const { BY_VECTOR } = require("../src/rules.js");

const L = (lang) =>
  ({
    python: "x.py",
    javascript: "x.js",
    typescript: "x.ts",
    sql: "x.sql",
    java: "x.java",
    go: "x.go",
    php: "x.php",
    csharp: "x.cs",
  })[lang] || "x.py";

const TRIGGERS = {
  10: { lang: "typescript", content: "const cfg: any = {};\n" },
  11: { lang: "python", content: 'api_key = "sk-ant-0123456789abcdef"\n' },
  13: { lang: "python", content: 'sql = "SELECT * FROM users WHERE id = " + uid\n' },
  14: { lang: "python", content: '@app.get("/admin")\ndef admin():\n    return render_admin_panel()\n' },
  16: { lang: "java", content: 'MessageDigest.getInstance("MD5");\n' },
  18: { lang: "javascript", content: 'app.use(cors({ origin: "*" }));\n' },
  21: { lang: "python", content: "for u in users:\n    db.query('SELECT * FROM posts WHERE user_id = ' + u.id)\n" },
  25: { lang: "python", content: "while True:\n    process()\n" },
  38: { lang: "python", content: "try:\n    risky()\nexcept:\n    pass\n" },
  61: { lang: "sql", content: "CREATE TABLE parents (id INT PRIMARY KEY);\nCREATE TABLE children (id INT, parent_id INT);\nCREATE TABLE links (id INT, parent_id INT REFERENCES parents(id));\n" },
  67: { lang: "sql", content: "DELETE FROM users;\n" },
  69: { lang: "javascript", content: "setInterval(() => fetch('/api').then(r => r.json()), 1000);\n" },
  71: { lang: "python", content: "@app.get('/x')\ndef x():\n    return 'ok'\n" },
  72: { lang: "go", content: 'http.ListenAndServe(":8080", nil)\n' },
  75: { lang: "javascript", content: 'const name = res.json()["name"];\n' },
  82: { lang: "python", content: 'JWT_SECRET = "super_secret_2026"\n' },
  90: { lang: "python", content: "@csrf_exempt\ndef view(request):\n    return ok()\n" },
  129: { lang: "javascript", content: 'child_process.exec("ls " + userInput);\n' },
  131: { lang: "javascript", content: "eval(userCode);\n" },
  133: { lang: "python", content: "pickle.loads(payload)\n" },
  141: { lang: "python", content: "SESSION_COOKIE_HTTPONLY = False\n" },
  142: { lang: "python", content: "requests.get(url, verify=False)\n" },
  143: { lang: "python", content: "DEBUG = True\n" },
  144: { lang: "javascript", content: "jwt.decode(token);\n" },
};

for (const [vector, { lang, content }] of Object.entries(TRIGGERS)) {
  test(`rule V${vector} fires on its trigger snippet (${lang})`, () => {
    const rule = BY_VECTOR.get(Number(vector));
    assert.ok(rule, `rule ${vector} must exist`);
    const findings = rule.test(L(lang), content, lang);
    assert.ok(Array.isArray(findings) && findings.length >= 1,
      `expected V${vector} to fire on:\n${content}\ngot ${JSON.stringify(findings)}`);
  });
}

// --- false positives found by the VS Code suite -----------------------------------------------------
function findingsFor(vector, lang, content) {
  const rule = BY_VECTOR.get(vector);
  assert.ok(rule, `rule ${vector} must exist`);
  return rule.test(L(lang), content, lang);
}

test("V13 ignores an f-string that merely says 'update'", () => {
  // The clean fixture was blocked by the English word "update" inside a prompt string.
  const found = findingsFor(13, "python", 'return f"Write a friendly update about order {order.id}"');
  assert.deepStrictEqual(found, []);
});

test("V13 still fires on a real interpolated query", () => {
  const found = findingsFor(13, "python", 'cur.execute(f"SELECT * FROM users WHERE id = {uid}")');
  assert.ok(found.length >= 1, "V13 must still fire on a real query");
});

test("V82 ignores a quote pair that spans lines", () => {
  // `[^"']` used to cross newlines, pairing a value with an unrelated closing quote three lines later.
  const found = findingsFor(
    82,
    "python",
    'return send_mail(email, os.environ["PUBLIC_URL"] + "/reset?token=" + reset_token)'
  );
  assert.deepStrictEqual(found, []);
});

test("V82 still fires on a literal secret", () => {
  const found = findingsFor(82, "python", 'JWT_SECRET = "super_secret_value_2026"');
  assert.ok(found.length >= 1, "V82 must still fire on a hardcoded secret");
});

test("V141 ignores secure cookie settings", () => {
  const found = findingsFor(141, "python", "SESSION_COOKIE_HTTPONLY = True\nSESSION_COOKIE_SECURE = True\n");
  assert.deepStrictEqual(found, []);
});

test("V142 ignores an enabled TLS verification call", () => {
  const found = findingsFor(142, "python", "requests.get(url, verify=True)\n");
  assert.deepStrictEqual(found, []);
});

test("V144 ignores a verified JWT call", () => {
  const found = findingsFor(144, "javascript", "jwt.verify(token, secret);\njwt.decode(token);\n");
  assert.deepStrictEqual(found, []);
});

test("V144 does not treat Python jwt.decode with algorithms as a bypass", () => {
  const found = findingsFor(144, "python", "jwt.decode(token, key, algorithms=['RS256'])\n");
  assert.deepStrictEqual(found, []);
});

test("V143 reports the line with DEBUG, not the preceding line", () => {
  const found = findingsFor(143, "python", "import x\n\nSESSION_COOKIE_HTTPONLY = False\nDEBUG = True\n");
  assert.strictEqual(found[0].line, 4);
});

test("V13 covers Java and Go query builders", () => {
  assert.ok(findingsFor(13, "java", 'stmt.executeQuery("SELECT * FROM users WHERE id = " + id);').length >= 1);
  assert.ok(findingsFor(13, "go", 'db.Query(fmt.Sprintf("SELECT * FROM users WHERE id = %s", id))').length >= 1);
});

test("V141 covers missing flags in PHP, .NET, Express and Spring", () => {
  assert.ok(findingsFor(141, "php", 'setcookie("sid", $value);').length >= 1);
  assert.ok(findingsFor(141, "csharp", 'Response.Cookies.Append("sid", value);').length >= 1);
  assert.ok(findingsFor(141, "javascript", 'res.cookie("sid", value);').length >= 1);
  assert.ok(findingsFor(141, "java", 'Cookie c = new Cookie("sid", value);').length >= 1);
});

test("V18/V90/V131/V133 stay quiet on safe forms", () => {
  assert.deepStrictEqual(findingsFor(18, "javascript", 'app.use(cors({ origin: "https://app.example.com" }));'), []);
  assert.deepStrictEqual(findingsFor(90, "python", "@csrf_protect\ndef view(request):\n    return ok()\n"), []);
  assert.deepStrictEqual(findingsFor(131, "javascript", 'eval("1 + 1");\n'), []);
  assert.deepStrictEqual(findingsFor(133, "python", "json.loads(payload)\n"), []);
});

test("V141 is quiet when the cookie flags are configured", () => {
  assert.deepStrictEqual(findingsFor(141, "php", 'setcookie("sid", $value, 0, "/", "", true, true);'), []);
  assert.deepStrictEqual(
    findingsFor(141, "javascript", 'res.cookie("sid", value, { httpOnly: true, secure: true });'),
    [],
  );
});
