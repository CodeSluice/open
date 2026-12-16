"use strict";

/**
 * Scope guard: the guardrails pack is the ONLY public projection of the vector catalog,
 * and it is deliberately narrow — exactly `id, name, category, category_name, severity,
 * domains` per vector. No descriptions, no detection strategies, no patterns.
 *
 * The full catalog (`engine/src/engine/vectors/vectors.json`, private repo) carries
 * `description`, `detection_strategy` and `implemented` on top of those six fields, and
 * the detector implementations live in `engine/src/engine/detectors/`. Keeping the pack to
 * exactly these six keys is what keeps that content private.
 *
 * This test fails if a future sync widens the pack. It is self-contained (it needs no
 * access to the private catalog), so it protects the PUBLIC repo too, where it ships with
 * the package. Mirrors `tests/test_catalog_sync.py::test_cli_pack_matches_the_catalog_projection`
 * on the engine side.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const PACK = path.join(__dirname, "..", "templates", "guardrails", "rules.json");
const ALLOWED_KEYS = ["category", "category_name", "domains", "id", "name", "severity"];
const FORBIDDEN_CONTENT = ["description", "detection_strategy", "static_patterns", "implemented"];

function readPack() {
  return JSON.parse(fs.readFileSync(PACK, "utf8"));
}

test("guardrails pack holds every vector in the catalog", () => {
  assert.equal(readPack().length, 144);
});

test("guardrails pack exposes only the six allowed fields", () => {
  for (const entry of readPack()) {
    const keys = Object.keys(entry).sort();
    assert.deepEqual(
      keys,
      ALLOWED_KEYS,
      `vector ${entry.id} exposes [${keys.join(", ")}] — the pack must stay a 6-field projection`,
    );
  }
});

test("guardrails pack carries no description, strategy or pattern content", () => {
  const raw = fs.readFileSync(PACK, "utf8").toLowerCase();
  for (const forbidden of FORBIDDEN_CONTENT) {
    assert.equal(
      raw.includes(forbidden),
      false,
      `pack leaks "${forbidden}" — that content is engine-private`,
    );
  }
});
