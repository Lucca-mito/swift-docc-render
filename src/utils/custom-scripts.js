/**
 * This source file is part of the Swift.org open source project
 *
 * Copyright (c) 2021 Apple Inc. and the Swift project authors
 * Licensed under Apache License v2.0 with Runtime Library Exception
 *
 * See https://swift.org/LICENSE.txt for license information
 * See https://swift.org/CONTRIBUTORS.txt for Swift project authors
*/

import { resolveAbsoluteUrl } from 'docc-render/utils/url-helper';

/**
 * Gets the identifier of the documentation archive that a page belongs to. A combined archive has
 * pages from multiple archives, each with its own custom scripts.
 * @param {string} pageIdentifierUrl The page's identifier, for example
 * `doc://org.swift.example/documentation/Example`.
 * @returns {string|undefined} The (percent-encoded) archive identifier.
 */
function archiveIdentifierForPage(pageIdentifierUrl) {
  return pageIdentifierUrl?.match(/^doc:\/\/([^/]+)/)?.[1];
}

/** The custom scripts of a single documentation archive. */
class CustomScripts {
  /**
   * @param {string} archiveIdentifier
   */
  constructor(archiveIdentifier) {
    /** The absolute URL of the scripts' entry point, custom.js, accounting for baseURL. */
    this.entryPointUrl = resolveAbsoluteUrl(`/custom-scripts/${archiveIdentifier}/custom.js`);
    /** A promise for whether there's a custom.js file, fetched once and then reused. */
    this.hasEntryPointPromise = undefined;
    /** The number of times that custom.js has been run. */
    this.runCount = 0;
  }

  /**
   * Fetches custom.js from the server to check whether it has any code. DocC creates an empty
   * custom.js if the documentation catalog doesn't have one, so documentation websites without
   * custom scripts don't log a 404.
   * @returns {Promise<boolean>} Whether custom.js exists and isn't empty.
   */
  async fetchHasEntryPoint() {
    const response = await fetch(this.entryPointUrl);
    if (!response.ok) {
      // If the file is absent, fail silently.
      return false;
    }
    return (await response.text()).trim() !== '';
  }

  /**
   * Checks whether there's a custom.js file to run, only requesting the file once.
   * @returns {Promise<boolean>} Whether custom.js exists and isn't empty.
   */
  hasEntryPoint() {
    if (!this.hasEntryPointPromise) {
      this.hasEntryPointPromise = this.fetchHasEntryPoint().catch((error) => {
        // Don't cache the failure, so that the next new content tries again.
        this.hasEntryPointPromise = undefined;
        throw error;
      });
    }
    return this.hasEntryPointPromise;
  }

  /**
   * Gets the URL to run custom.js from.
   *
   * The browser runs a JavaScript module only once per URL. To avoid this for custom.js, we add
   * (then increment) a query to the URL on every run after the first. The modules that custom.js
   * imports still run only once, since their URLs don't change.
   * @returns {string}
   */
  urlForNextRun() {
    const query = this.runCount > 0 ? `?run=${this.runCount}` : '';
    this.runCount += 1;
    return `${this.entryPointUrl}${query}`;
  }

  /**
   * Runs custom.js by adding a module script element for it to the document's head, and removes
   * the element once the script has run or failed to load.
   *
   * Unlike evaluating the script's source code with `eval` or `new Function`, this works on
   * websites whose Content Security Policy disallows `unsafe-eval`.
   * @returns {Promise<void>} A promise that resolves once the script has run, or rejects if it
   * fails to load.
   */
  async runEntryPoint() {
    const scriptElement = document.createElement('script');
    scriptElement.type = 'module';
    scriptElement.src = this.urlForNextRun();

    try {
      await new Promise((resolve, reject) => {
        scriptElement.addEventListener('load', resolve, { once: true });
        scriptElement.addEventListener('error', () => {
          reject(new Error(`Failed to load ${scriptElement.src}.`));
        }, { once: true });

        document.head.appendChild(scriptElement);
      });
    } finally {
      scriptElement.remove();
    }
  }
}

/** The custom scripts of each archive whose pages have been visited, by archive identifier. */
const customScriptsByArchive = new Map();

/**
 * Runs the custom scripts of the archive that a page belongs to, starting from custom.js, if there
 * is one, once the page's new content has been rendered: both on the initial page load and each
 * time the reader navigates to new content.
 * @param {string} pageIdentifierUrl The page's identifier, for example
 * `doc://org.swift.example/documentation/Example`.
 * @returns {Promise<void>}
 */
// eslint-disable-next-line import/prefer-default-export
export async function runCustomScriptsForNewContent(pageIdentifierUrl) {
  const archiveIdentifier = archiveIdentifierForPage(pageIdentifierUrl);
  if (!archiveIdentifier) return;

  if (!customScriptsByArchive.has(archiveIdentifier)) {
    customScriptsByArchive.set(archiveIdentifier, new CustomScripts(archiveIdentifier));
  }
  const customScripts = customScriptsByArchive.get(archiveIdentifier);

  if (await customScripts.hasEntryPoint()) {
    await customScripts.runEntryPoint();
  }
}
