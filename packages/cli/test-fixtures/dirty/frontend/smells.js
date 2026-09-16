// DELIBERATELY BAD — JS smell fixture (category 12).
export function check(input) {
  // V119: loose equality
  if (input == "admin") return true;
  if (input != "") return false;
  // V123: empty catch
  try {
    risky();
  } catch (e) {
  }
  // V123: empty promise catch
  fetch("/api").then((r) => r.json()).catch(() => {});
  return input;
}
