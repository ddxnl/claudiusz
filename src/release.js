// Where releases live. The release workflow (.github/workflows/release.yml) uploads these asset names.
export const REPO = "ddxnl/claudiusz";
export const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
export const EXTENSION_ASSET = "forms-solver-extension.zip";
export const SOURCE_ASSET = "forms-solver.tar.gz"; // whole project, used by install.sh and the helper update
export const latestAssetUrl = (name) => `https://github.com/${REPO}/releases/latest/download/${name}`;
