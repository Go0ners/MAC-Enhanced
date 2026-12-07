const { expect } = require("../common");

// Load configExporter in a Node.js context by setting up the global window object
// configExporter.js assigns to window.configExporter, so we mock window as global
global.window = global;
delete require.cache[require.resolve("../../src/js/background/configExporter.js")];
require("../../src/js/background/configExporter.js");
const configExporter = global.configExporter;

describe("configExporter", function () {

  describe("escapeCSV", function () {
    it("should return simple values unchanged", function () {
      expect(configExporter.escapeCSV("hello")).to.equal("hello");
    });

    it("should wrap values with commas in quotes", function () {
      expect(configExporter.escapeCSV("hello,world")).to.equal("\"hello,world\"");
    });

    it("should wrap values with quotes and double them", function () {
      expect(configExporter.escapeCSV("say \"hi\"")).to.equal("\"say \"\"hi\"\"\"");
    });

    it("should wrap values with newlines in quotes", function () {
      expect(configExporter.escapeCSV("line1\nline2")).to.equal("\"line1\nline2\"");
    });

    it("should convert non-string values to string", function () {
      expect(configExporter.escapeCSV(42)).to.equal("42");
      expect(configExporter.escapeCSV(true)).to.equal("true");
    });
  });

  describe("parseCSVLine", function () {
    it("should parse simple comma-separated values", function () {
      expect(configExporter.parseCSVLine("a,b,c")).to.deep.equal(["a", "b", "c"]);
    });

    it("should parse quoted fields", function () {
      expect(configExporter.parseCSVLine("\"hello,world\",b,c")).to.deep.equal(["hello,world", "b", "c"]);
    });

    it("should handle escaped quotes inside quoted fields", function () {
      expect(configExporter.parseCSVLine("\"say \"\"hi\"\"\",b")).to.deep.equal(["say \"hi\"", "b"]);
    });

    it("should handle empty fields", function () {
      expect(configExporter.parseCSVLine("a,,c")).to.deep.equal(["a", "", "c"]);
    });
  });

  describe("toJSON", function () {
    it("should produce valid indented JSON", function () {
      const data = { version: "1.0", containers: [], sites: [] };
      const result = configExporter.toJSON(data);
      expect(JSON.parse(result)).to.deep.equal(data);
      expect(result).to.include("\n");
    });
  });

  describe("toCSV", function () {
    it("should produce header + one line per site", function () {
      const data = {
        containers: [
          { userContextId: "1", name: "Work", color: "blue", icon: "briefcase" }
        ],
        sites: [
          { hostname: "github.com", userContextId: "1", neverAsk: true },
          { hostname: "gitlab.com", userContextId: "1", neverAsk: false }
        ]
      };
      const csv = configExporter.toCSV(data);
      const lines = csv.split("\n");
      expect(lines).to.have.length(3); // header + 2 sites
      expect(lines[0]).to.equal("hostname,containerName,containerColor,containerIcon,neverAsk");
      expect(lines[1]).to.include("github.com");
      expect(lines[1]).to.include("Work");
    });

    it("should skip sites with unknown container", function () {
      const data = {
        containers: [
          { userContextId: "1", name: "Work", color: "blue", icon: "briefcase" }
        ],
        sites: [
          { hostname: "github.com", userContextId: "1", neverAsk: true },
          { hostname: "unknown.com", userContextId: "99", neverAsk: false }
        ]
      };
      const csv = configExporter.toCSV(data);
      const lines = csv.split("\n");
      expect(lines).to.have.length(2); // header + 1 valid site
    });
  });
});
