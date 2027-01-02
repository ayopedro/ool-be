/** How a family is named: the couple's choice, or worked out from their surnames. */

/** Each name once, ignoring case and spacing at the ends; the first spelling wins. */
function uniqueNames(names: string[]) {
  const seen = new Map<string, string>();
  for (const name of names.map((value) => value.trim()).filter(Boolean))
    if (!seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  return [...seen.values()];
}

const nameParts = (surname: string) =>
  surname
    .toLowerCase()
    .split(/[\s\-‐‑–—]+/u)
    .filter(Boolean);

/**
 * The family names a couple can choose from: each of their surnames, and both together.
 * Carter and Shaw-Carter give "Carter", "Shaw-Carter" and "Carter & Shaw-Carter". With one
 * surname there's nothing to choose.
 */
export function familyNameOptions(lastNames: string[]) {
  const unique = uniqueNames(lastNames).sort((a, b) => a.localeCompare(b));
  return unique.length > 1 ? [...unique, unique.join(' & ')] : unique;
}

/** The name a parent chose, if it's still one their surnames allow. */
export function chosenFamilyName(
  chosen: (string | null | undefined)[],
  lastNames: string[],
) {
  const options = familyNameOptions(lastNames);
  return chosen.find((name) => name && options.includes(name)) ?? null;
}

/**
 * The surnames a family is named by, A to Z, each once. One whose every part is in another, longer
 * surname is left out, so Carter and Shaw-Carter give just Shaw-Carter.
 */
export function familySurnames(lastNames: string[]) {
  const unique = uniqueNames(lastNames);
  return unique
    .filter((name) => {
      const parts = nameParts(name);
      return !unique.some((other) => {
        if (other === name) return false;
        const otherParts = nameParts(other);
        return (
          otherParts.length > parts.length &&
          parts.every((part) => otherParts.includes(part))
        );
      });
    })
    .sort((a, b) => a.localeCompare(b));
}
