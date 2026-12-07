#!/usr/bin/env node
/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/*
 * Copies src/ to build/src/ and fixes, in that copy only, the translations
 * pulled from Mozilla's l10n submodule (src/_locales) that the add-ons linter
 * rejects: a message using a $placeholder$ it does not declare. Translators
 * sometimes write "$$keyId$$" (an escaped, literal "$keyId$") and drop the
 * placeholder block, so Firefox shows "$keyId$" instead of the number.
 *
 * The fix restores "$name$" and copies the placeholder definitions from the
 * English message. The submodule itself is left untouched.
 */

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const src = path.join(root, "src");
const out = path.join(root, "build", "src");

fs.rmSync(path.join(root, "build"), { recursive: true, force: true });
fs.cpSync(src, out, {
  recursive: true,
  // The l10n repository's own files are not part of the add-on.
  filter: (file) => !/[\\/]_locales[\\/](\.git|\.github)(?:[\\/]|$)/.test(file),
});

const localesDir = path.join(out, "_locales");
const english = JSON.parse(fs.readFileSync(path.join(localesDir, "en", "messages.json"), "utf8"));
const placeholderRe = /\$([A-Za-z0-9_@]+)\$/g;
let fixed = 0;

for (const locale of fs.readdirSync(localesDir)) {
  const file = path.join(localesDir, locale, "messages.json");
  if (locale === "en" || !fs.existsSync(file)) {
    continue;
  }
  const messages = JSON.parse(fs.readFileSync(file, "utf8"));
  let changed = false;

  for (const [key, entry] of Object.entries(messages)) {
    const reference = english[key] && english[key].placeholders;
    if (!reference || typeof entry.message !== "string") {
      continue;
    }
    // "$$name$$" -> "$name$" for the placeholders the English message defines.
    let message = entry.message;
    for (const name of Object.keys(reference)) {
      message = message.split(`$$${name}$$`).join(`$${name}$`);
    }
    const declared = new Set(Object.keys(entry.placeholders || {}).map(n => n.toLowerCase()));
    const used = [...message.matchAll(placeholderRe)].map(m => m[1].toLowerCase());
    const missing = used.filter(name => !declared.has(name));
    if (message === entry.message && missing.length === 0) {
      continue;
    }
    entry.message = message;
    entry.placeholders = { ...reference, ...entry.placeholders };
    changed = true;
    fixed++;
  }

  if (changed) {
    fs.writeFileSync(file, JSON.stringify(messages, null, 2) + "\n");
  }
}

console.log(`Staged build/src (${fixed} translation${fixed === 1 ? "" : "s"} fixed).`);
