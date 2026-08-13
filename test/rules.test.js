// Per-rule tests: every one of the 13 quick-scan rules must fire on a minimal
// trigger snippet — a broken regex would otherwise ship silently (the dirty-
// fixture test only asserts 6 of them).
const assert = require("node:assert");
const { test } = require("node:test");
const { BY_VECTOR } = require("../src/rules.js");

const L = (lang) => (lang === "typescript" ? "x.ts" : lang === "javascript" ? "x.js" : lang === "sql" ? "x.sql" : "x.py");

const TRIGGERS = {
  10: { lang: "typescript", content: "const cfg: any = {};\n" },
  11: { lang: "python", content: 'api_key = "sk-ant-0123456789abcdef"\n' },
  13: { lang: "python", content: 'sql = "SELECT * FROM users WHERE id = " + uid\n' },
  14: { lang: "python", content: '@app.get("/admin")\ndef admin():\n    return render_admin_panel()\n' },
  21: { lang: "python", content: "for u in users:\n    db.query('SELECT * FROM posts WHERE user_id = ' + u.id)\n" },
  25: { lang: "python", content: "while True:\n    process()\n" },
  38: { lang: "python", content: "try:\n    risky()\nexcept:\n    pass\n" },
  61: { lang: "sql", content: "CREATE TABLE parents (id INT PRIMARY KEY);\nCREATE TABLE children (id INT, parent_id INT);\nCREATE TABLE links (id INT, parent_id INT REFERENCES parents(id));\n" },
  67: { lang: "sql", content: "DELETE FROM users;\n" },
  69: { lang: "javascript", content: "setInterval(() => fetch('/api').then(r => r.json()), 1000);\n" },
  71: { lang: "python", content: "@app.get('/x')\ndef x():\n    return 'ok'\n" },
  75: { lang: "javascript", content: 'const name = res.json()["name"];\n' },
  82: { lang: "python", content: 'JWT_SECRET = "super_secret_2026"\n' },
};

for (const [vector, { lang, content }] of Object.entries(TRIGGERS)) {
  test(`rule V${vector} fires on its trigger snippet (${lang})`, () => {
    const rule = BY_VECTOR.get(Number(vector));
    assert.ok(rule, `rule ${vector} must exist`);
    const findings = rule.test(L(lang), content);
    assert.ok(Array.isArray(findings) && findings.length >= 1,
      `expected V${vector} to fire on:\n${content}\ngot ${JSON.stringify(findings)}`);
  });
}
