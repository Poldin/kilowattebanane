/** Public URLs for Stima Luce. Internal module names stay unchanged. */
export const STIMA_LUCE_PATH = "/stima-luce";
export const STIMA_LUCE_API_PATH = "/api/stima-luce";
export const LEGACY_ANNO_LUCE_PATH = "/anno-luce";
export const LEGACY_ANNO_LUCE_API_PATH = "/api/anno-luce";

export const STIMA_LUCE_NAME = "Stima Luce";
export const STIMA_LUCE_FULL_NAME = "Stima Luce by Kilowatt e Banane";

export function stimaLuceAccountPath() {
  return `${STIMA_LUCE_PATH}/account`;
}

export function stimaLuceLoginPath(next?: string) {
  if (!next) return `${STIMA_LUCE_PATH}/accedi`;
  return `${STIMA_LUCE_PATH}/accedi?next=${encodeURIComponent(next)}`;
}

export function isForecastServicePath(path: string) {
  return (
    path === STIMA_LUCE_PATH ||
    path.startsWith(`${STIMA_LUCE_PATH}/`) ||
    path === LEGACY_ANNO_LUCE_PATH ||
    path.startsWith(`${LEGACY_ANNO_LUCE_PATH}/`)
  );
}

/** Map a legacy public path onto the current one. Auth callback and OAuth consent stay reachable on the old path. */
export function canonicalForecastPath(path: string) {
  if (path === LEGACY_ANNO_LUCE_PATH) return STIMA_LUCE_PATH;
  if (path.startsWith(`${LEGACY_ANNO_LUCE_PATH}/`)) {
    return `${STIMA_LUCE_PATH}${path.slice(LEGACY_ANNO_LUCE_PATH.length)}`;
  }
  return path;
}
