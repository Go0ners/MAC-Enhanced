/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

Utils.applyTheme();

document.querySelector("#import-btn").addEventListener("click", async () => {
  const fileInput = document.getElementById("import-file");
  const file = fileInput.files[0];
  const statusEl = document.getElementById("import-status");

  if (!file) {
    statusEl.className = "error";
    statusEl.textContent = "Aucun fichier sélectionné.";
    return;
  }

  statusEl.textContent = "Import en cours...";
  statusEl.className = "pending";

  try {
    const rawData = await file.text();
    const format = file.name.endsWith(".csv") ? "csv" : "json";
    const strategy = document.getElementById("import-strategy").value;

    const result = await browser.runtime.sendMessage({
      method: "importConfig",
      data: rawData,
      format,
      strategy
    });

    if (result.success) {
      statusEl.className = "success";
      statusEl.textContent = `Import réussi : ${result.sitesImported} sites importés, `
        + `${result.containersCreated} conteneurs créés, `
        + `${result.containersMatched} conteneurs existants réutilisés.`;
    } else {
      statusEl.className = "error";
      statusEl.textContent = `Import partiel : ${result.sitesImported} sites importés, `
        + `${result.errors.length} erreur(s). `
        + result.errors.join("; ");
    }
  } catch (e) {
    statusEl.className = "error";
    statusEl.textContent = `Erreur : ${e.message}`;
  }
});
