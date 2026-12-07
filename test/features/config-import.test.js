const { expect } = require("../common");
const sinon = require("sinon");

describe("configImporter.resolveContainers", function () {
  let configImporter;
  let browserStub;
  let identityStateStub;
  let backgroundLogicStub;

  beforeEach(function () {
    // Stub browser.contextualIdentities
    browserStub = {
      contextualIdentities: {
        query: sinon.stub(),
        create: sinon.stub()
      }
    };

    // Stub identityState.lookupCookieStoreId
    identityStateStub = {
      lookupCookieStoreId: sinon.stub()
    };

    // Stub backgroundLogic.getUserContextIdFromCookieStoreId
    backgroundLogicStub = {
      getUserContextIdFromCookieStoreId: sinon.stub()
    };

    // Set up globals that configImporter.js expects
    global.browser = browserStub;
    global.identityState = identityStateStub;
    global.backgroundLogic = backgroundLogicStub;
    global.window = global;

    // Clear require cache and load the module
    delete require.cache[require.resolve("../../src/js/background/configImporter.js")];
    require("../../src/js/background/configImporter.js");
    configImporter = global.configImporter;
  });

  afterEach(function () {
    delete global.browser;
    delete global.identityState;
    delete global.backgroundLogic;
    delete global.configImporter;
    delete global.window;
  });

  it("should match containers by macAddonUUID first", async function () {
    const importedContainers = [
      { userContextId: "1", name: "Work", color: "blue", icon: "briefcase", macAddonUUID: "uuid-123" }
    ];

    browserStub.contextualIdentities.query.resolves([]);
    identityStateStub.lookupCookieStoreId.withArgs("uuid-123").resolves("firefox-container-5");
    backgroundLogicStub.getUserContextIdFromCookieStoreId.withArgs("firefox-container-5").returns("5");

    const result = await configImporter.resolveContainers(importedContainers);

    expect(result.containerMap.get("1")).to.equal("5");
    expect(result.containersMatched).to.equal(1);
    expect(result.containersCreated).to.equal(0);
  });

  it("should match containers by name+color+icon when no macAddonUUID", async function () {
    const importedContainers = [
      { userContextId: "1", name: "Work", color: "blue", icon: "briefcase" }
    ];

    browserStub.contextualIdentities.query.resolves([
      { name: "Work", color: "blue", icon: "briefcase", cookieStoreId: "firefox-container-3" }
    ]);
    backgroundLogicStub.getUserContextIdFromCookieStoreId.withArgs("firefox-container-3").returns("3");

    const result = await configImporter.resolveContainers(importedContainers);

    expect(result.containerMap.get("1")).to.equal("3");
    expect(result.containersMatched).to.equal(1);
    expect(result.containersCreated).to.equal(0);
  });

  it("should create containers when no match is found", async function () {
    const importedContainers = [
      { userContextId: "1", name: "NewContainer", color: "green", icon: "circle" }
    ];

    browserStub.contextualIdentities.query.resolves([]);
    browserStub.contextualIdentities.create.resolves({
      cookieStoreId: "firefox-container-10"
    });
    backgroundLogicStub.getUserContextIdFromCookieStoreId.withArgs("firefox-container-10").returns("10");

    const result = await configImporter.resolveContainers(importedContainers);

    expect(result.containerMap.get("1")).to.equal("10");
    expect(result.containersCreated).to.equal(1);
    expect(result.containersMatched).to.equal(0);
    expect(browserStub.contextualIdentities.create).to.have.been.calledWith({
      name: "NewContainer",
      color: "green",
      icon: "circle"
    });
  });

  it("should prefer macAddonUUID match over name+color+icon match", async function () {
    const importedContainers = [
      { userContextId: "1", name: "Work", color: "blue", icon: "briefcase", macAddonUUID: "uuid-abc" }
    ];

    // Both UUID and name+color+icon would match different containers
    browserStub.contextualIdentities.query.resolves([
      { name: "Work", color: "blue", icon: "briefcase", cookieStoreId: "firefox-container-7" }
    ]);
    identityStateStub.lookupCookieStoreId.withArgs("uuid-abc").resolves("firefox-container-2");
    backgroundLogicStub.getUserContextIdFromCookieStoreId.withArgs("firefox-container-2").returns("2");

    const result = await configImporter.resolveContainers(importedContainers);

    // Should use UUID match (container 2), not name+color+icon match (container 7)
    expect(result.containerMap.get("1")).to.equal("2");
    expect(result.containersMatched).to.equal(1);
  });

  it("should handle multiple containers with mixed matching", async function () {
    const importedContainers = [
      { userContextId: "1", name: "Work", color: "blue", icon: "briefcase", macAddonUUID: "uuid-1" },
      { userContextId: "2", name: "Personal", color: "green", icon: "circle" },
      { userContextId: "3", name: "Brand New", color: "red", icon: "fingerprint" }
    ];

    browserStub.contextualIdentities.query.resolves([
      { name: "Personal", color: "green", icon: "circle", cookieStoreId: "firefox-container-4" }
    ]);

    // Container 1: matched by UUID
    identityStateStub.lookupCookieStoreId.withArgs("uuid-1").resolves("firefox-container-8");
    backgroundLogicStub.getUserContextIdFromCookieStoreId.withArgs("firefox-container-8").returns("8");

    // Container 2: matched by name+color+icon
    backgroundLogicStub.getUserContextIdFromCookieStoreId.withArgs("firefox-container-4").returns("4");

    // Container 3: created
    browserStub.contextualIdentities.create.resolves({ cookieStoreId: "firefox-container-11" });
    backgroundLogicStub.getUserContextIdFromCookieStoreId.withArgs("firefox-container-11").returns("11");

    const result = await configImporter.resolveContainers(importedContainers);

    expect(result.containerMap.get("1")).to.equal("8");
    expect(result.containerMap.get("2")).to.equal("4");
    expect(result.containerMap.get("3")).to.equal("11");
    expect(result.containersMatched).to.equal(2);
    expect(result.containersCreated).to.equal(1);
  });

  it("should fall back to name+color+icon when macAddonUUID lookup returns false", async function () {
    const importedContainers = [
      { userContextId: "1", name: "Work", color: "blue", icon: "briefcase", macAddonUUID: "unknown-uuid" }
    ];

    browserStub.contextualIdentities.query.resolves([
      { name: "Work", color: "blue", icon: "briefcase", cookieStoreId: "firefox-container-6" }
    ]);
    identityStateStub.lookupCookieStoreId.withArgs("unknown-uuid").resolves(false);
    backgroundLogicStub.getUserContextIdFromCookieStoreId.withArgs("firefox-container-6").returns("6");

    const result = await configImporter.resolveContainers(importedContainers);

    expect(result.containerMap.get("1")).to.equal("6");
    expect(result.containersMatched).to.equal(1);
  });

  it("should return an empty map for empty input", async function () {
    browserStub.contextualIdentities.query.resolves([]);

    const result = await configImporter.resolveContainers([]);

    expect(result.containerMap.size).to.equal(0);
    expect(result.containersCreated).to.equal(0);
    expect(result.containersMatched).to.equal(0);
  });
});
