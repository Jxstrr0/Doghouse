// Doghouse entry point. For now it only shows the version; the cab screen
// arrives in milestone 1's later PRs.

const versionEl = document.getElementById('version');
if (versionEl) versionEl.textContent = `v${__APP_VERSION__}`;
