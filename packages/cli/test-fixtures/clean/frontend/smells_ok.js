// CLEAN — strict equality, handled errors, no filler.
export function check(input) {
  if (input === "admin") return true;
  if (input !== "") return false;
  try {
    risky();
  } catch (e) {
    console.error("risky failed", e);
  }
  fetch("/api")
    .then((r) => r.json())
    .catch((err) => console.error("fetch failed", err));
  return input;
}
