window.configImporter = {
  VALID_COLORS: ["blue","turquoise","green","yellow","orange","red","pink","purple","toolbar"],
  VALID_ICONS: ["fingerprint","briefcase","dollar","cart","circle","gift","vacation","food","fruit","pet","tree","chill","fence"],

  // Le navigateur peut exposer d'autres couleurs/icônes (ContainerStyle) :
  // on les accepte en plus de la liste de base.
  validColors() {
    return new Set([...this.VALID_COLORS, ...ContainerStyle.colorNames()]);
  },

  validIcons() {
    return new Set([...this.VALID_ICONS, ...ContainerStyle.iconNames()]);
  },

  /**
   * Parse et valide les données importées (JSON ou CSV).
   * @param {string} rawData - Contenu brut du fichier
   * @param {string} format - "json" ou "csv"
   * @returns {Object} ExportData validé
   * @throws {Error} si données invalides
   */
  parseAndValidate(rawData, format) {
    let data;

    if (format === "json") {
      data = JSON.parse(rawData); // throws if invalid JSON

      if (!data.version || typeof data.version !== "string") {
        throw new Error("Champ 'version' manquant ou invalide");
      }
      if (!Array.isArray(data.containers)) {
        throw new Error("Champ 'containers' manquant ou invalide");
      }
      if (!Array.isArray(data.sites)) {
        throw new Error("Champ 'sites' manquant ou invalide");
      }

      const validColors = this.validColors();
      const validIcons = this.validIcons();
      for (const c of data.containers) {
        if (!c.name || typeof c.name !== "string" || c.name.length > 50) {
          throw new Error(`Conteneur invalide: nom '${c.name}'`);
        }
        if (!validColors.has(c.color)) {
          throw new Error(`Couleur invalide: '${c.color}'`);
        }
        if (!validIcons.has(c.icon)) {
          throw new Error(`Icône invalide: '${c.icon}'`);
        }
      }

      const containerIds = new Set(data.containers.map(c => c.userContextId));
      for (const s of data.sites) {
        if (!s.hostname || typeof s.hostname !== "string") {
          throw new Error(`Hostname invalide: '${s.hostname}'`);
        }
        if (!containerIds.has(s.userContextId)) {
          throw new Error(`Site '${s.hostname}' référence un conteneur inexistant: '${s.userContextId}'`);
        }
      }

    } else if (format === "csv") {
      const lines = rawData.trim().split("\n");
      if (lines.length < 2) {
        throw new Error("Fichier CSV vide ou sans données");
      }

      const header = lines[0].split(",").map(h => h.trim());
      const requiredHeaders = ["hostname", "containerName", "containerColor", "containerIcon"];
      for (const rh of requiredHeaders) {
        if (!header.includes(rh)) {
          throw new Error(`En-tête CSV manquant: '${rh}'`);
        }
      }

      const containers = new Map();
      const sites = [];
      let containerIdCounter = 1;

      for (let i = 1; i < lines.length; i++) {
        const cols = configExporter.parseCSVLine(lines[i]);
        const hostname = cols[header.indexOf("hostname")];
        const name = cols[header.indexOf("containerName")];
        const color = cols[header.indexOf("containerColor")];
        const icon = cols[header.indexOf("containerIcon")];
        const neverAsk = cols[header.indexOf("neverAsk")] === "true";

        const containerKey = `${name}|${color}|${icon}`;
        if (!containers.has(containerKey)) {
          containers.set(containerKey, {
            userContextId: String(containerIdCounter++),
            name, color, icon
          });
        }

        sites.push({
          hostname,
          userContextId: containers.get(containerKey).userContextId,
          neverAsk
        });
      }

      data = {
        version: "1.0",
        exportDate: new Date().toISOString(),
        extensionVersion: "unknown",
        containers: Array.from(containers.values()),
        sites
      };
    }

    return data;
  },

  /**
   * Résout le mapping conteneur importé → conteneur local.
   * @param {Object[]} importedContainers - Liste des conteneurs importés
   * @returns {Promise<Map<string, string>>} Map userContextId importé → local
   */
  async resolveContainers(importedContainers) {
    const existingIdentities = await browser.contextualIdentities.query({});
    const containerMap = new Map();
    let containersCreated = 0;
    let containersMatched = 0;

    for (const importedContainer of importedContainers) {
      let matched = null;

      // Try matching by macAddonUUID first
      if (importedContainer.macAddonUUID) {
        const cookieStoreId = await identityState.lookupCookieStoreId(
          importedContainer.macAddonUUID
        );
        if (cookieStoreId) {
          const ucId = backgroundLogic.getUserContextIdFromCookieStoreId(cookieStoreId);
          if (ucId) matched = ucId;
        }
      }

      // Then try matching by name + color + icon
      if (!matched) {
        const found = existingIdentities.find(
          id => id.name === importedContainer.name
            && id.color === importedContainer.color
            && id.icon === importedContainer.icon
        );
        if (found) {
          matched = backgroundLogic.getUserContextIdFromCookieStoreId(found.cookieStoreId);
        }
      }

      if (matched) {
        containerMap.set(importedContainer.userContextId, String(matched));
        containersMatched++;
      } else {
        // Create the container
        const newIdentity = await browser.contextualIdentities.create({
          name: importedContainer.name,
          color: importedContainer.color,
          icon: importedContainer.icon
        });
        const newUcId = backgroundLogic.getUserContextIdFromCookieStoreId(
          newIdentity.cookieStoreId
        );
        containerMap.set(importedContainer.userContextId, String(newUcId));
        containersCreated++;
      }
    }

    return { containerMap, containersCreated, containersMatched };
  },

  /**
   * Applique les assignations de sites.
   * @param {Object[]} sites - Liste des assignations
   * @param {Map<string, string>} containerMap - Map userContextId importé → local
   * @returns {Promise<{created: number, updated: number, errors: string[]}>}
   */
  async applySiteAssignments(sites, containerMap) {
    let sitesImported = 0;
    let sitesSkipped = 0;
    const errors = [];

    for (const site of sites) {
      const localUcId = containerMap.get(site.userContextId);
      if (!localUcId) {
        errors.push(`Conteneur introuvable pour ${site.hostname}`);
        sitesSkipped++;
        continue;
      }
      try {
        await assignManager.storageArea.set(`https://${site.hostname}`, {
          userContextId: localUcId,
          neverAsk: !!site.neverAsk
        });
        sitesImported++;
      } catch (e) {
        errors.push(`Erreur pour ${site.hostname}: ${e.message}`);
        sitesSkipped++;
      }
    }

    return { sitesImported, sitesSkipped, errors };
  },

  /**
   * Importe une configuration complète.
   * @param {string} rawData - Contenu brut du fichier
   * @param {string} format - "json" ou "csv"
   * @param {string} strategy - "merge" ou "replace"
   * @returns {Promise<Object>} ImportResult
   */
  async importConfig(rawData, format, strategy) {
    const result = {
      success: false,
      containersCreated: 0,
      containersMatched: 0,
      sitesImported: 0,
      sitesSkipped: 0,
      errors: []
    };

    // Step 1: Parse and validate
    await ContainerStyle.load();
    let exportData;
    try {
      exportData = this.parseAndValidate(rawData, format);
    } catch (e) {
      result.errors.push(e.message);
      return result;
    }

    // Step 2: If strategy "replace", delete existing assignments
    if (strategy === "replace") {
      const existingSites = await assignManager.storageArea.getAssignedSites();
      for (const key of Object.keys(existingSites)) {
        // Passe par storageArea.remove pour retirer aussi l'association
        // côté Firefox, sinon elle serait réimportée au prochain démarrage.
        await assignManager.storageArea.remove(key);
      }
    }

    // Step 3: Resolve containers
    const { containerMap, containersCreated, containersMatched } =
      await this.resolveContainers(exportData.containers);
    result.containersCreated = containersCreated;
    result.containersMatched = containersMatched;

    // Step 4: Apply site assignments
    const { sitesImported, sitesSkipped, errors } =
      await this.applySiteAssignments(exportData.sites, containerMap);
    result.sitesImported = sitesImported;
    result.sitesSkipped = sitesSkipped;
    result.errors.push(...errors);

    result.success = result.errors.length === 0;
    return result;
  }
};
