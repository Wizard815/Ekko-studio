// Wizard's fork lists and downloads Hermes runtimes and Web UI packages only from
// its own GitHub releases (.github/workflows/desktop-house.yml), never from
// upstream Ekko: upstream runtimes carry stock Hermes Agent, not the fork.
export const HOUSE_GITHUB_REPO = 'Wizard815/Ekko-studio'
export const HOUSE_MANIFEST_URL = `https://github.com/${HOUSE_GITHUB_REPO}/releases/latest/download/versions.json`
export const HOUSE_DOWNLOAD_BASE_URL = `https://github.com/${HOUSE_GITHUB_REPO}/releases/download`
