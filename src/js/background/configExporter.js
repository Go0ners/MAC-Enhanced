window.configExporter = {

  /**
   * Échappe une valeur pour inclusion dans un champ CSV.
   * Encadre de guillemets si la valeur contient une virgule, un guillemet ou un retour à la ligne.
   * Double les guillemets internes.
   * @param {*} value - Valeur à échapper (convertie en chaîne)
   * @returns {string} Valeur sûre pour CSV
   */
  escapeCSV(value) {
    const str = String(value);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  },

  /**
   * Parse une ligne CSV en respectant les guillemets échappés.
   * @param {string} line - Ligne CSV à parser
   * @returns {string[]} Tableau des valeurs extraites
   */
  parseCSVLine(line) {
    const result = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      if (inQuotes) {
        if (line[i] === '"' && line[i + 1] === '"') {
          current += '"';
          i++;
        } else if (line[i] === '"') {
          inQuotes = false;
        } else {
          current += line[i];
        }
      } else {
        if (line[i] === '"') {
          inQuotes = true;
        } else if (line[i] === ",") {
          result.push(current.trim());
          current = "";
        } else {
          current += line[i];
        }
      }
    }
    result.push(current.trim());
    return result;
  },

  /**
   * Collecte les conteneurs et leurs sites assignés.
   * @returns {Promise<Object>} ExportData
   */
  async collectData() {
      // Étape 1 : Collecter les conteneurs
      const identities = await browser.contextualIdentities.query({});
      const containers = [];
      for (const identity of identities) {
        const state = await identityState.storageArea.get(identity.cookieStoreId);
        const userContextId = backgroundLogic.getUserContextIdFromCookieStoreId(
          identity.cookieStoreId
        );
        containers.push({
          userContextId: String(userContextId),
          name: identity.name,
          color: identity.color,
          icon: identity.icon,
          macAddonUUID: state ? state.macAddonUUID : null
        });
      }

      // Étape 2 : Collecter les assignations de sites
      const allSites = await assignManager.storageArea.getAssignedSites();
      const sites = Object.values(allSites).map(site => ({
        hostname: site.hostname,
        userContextId: String(site.userContextId),
        neverAsk: !!site.neverAsk
      }));

      // Étape 3 : Assembler l'objet export
      return {
        version: "1.0",
        exportDate: new Date().toISOString(),
        extensionVersion: browser.runtime.getManifest().version,
        containers,
        sites
      };
    },

  /**
   * Sérialise les données en JSON.
   * @param {Object} data - ExportData
   * @returns {string} JSON formaté
   */
  toJSON(data) {
    return JSON.stringify(data, null, 2);
  },

  /**
   * Sérialise les données en CSV.
   * @param {Object} data - ExportData
   * @returns {string} CSV avec en-têtes
   */
  toCSV(data) {
    const csvLines = ["hostname,containerName,containerColor,containerIcon,neverAsk"];
    const containerMap = new Map(data.containers.map(c => [c.userContextId, c]));
    for (const site of data.sites) {
      const container = containerMap.get(site.userContextId);
      if (container) {
        csvLines.push(
          `${this.escapeCSV(site.hostname)},${this.escapeCSV(container.name)},${container.color},${container.icon},${site.neverAsk}`
        );
      }
    }
    return csvLines.join("\n");
  },

  /**
   * Exporte la configuration complète.
   * @param {string} format - "json" ou "csv"
   * @returns {Promise<{data: string, filename: string, mimeType: string}>}
   */
  async exportConfig(format) {
    const exportData = await this.collectData();
    if (format === "json") {
      return {
        data: this.toJSON(exportData),
        filename: `mac-config-${Date.now()}.json`,
        mimeType: "application/json"
      };
    } else {
      return {
        data: this.toCSV(exportData),
        filename: `mac-config-${Date.now()}.csv`,
        mimeType: "text/csv"
      };
    }
  }
};
