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
 * Gets the URL of the custom scripts' entry point, custom.js.
 * @returns {string} The absolute URL of custom.js, accounting for baseURL.
 */
function customScriptsEntryPointUrl() {
  return resolveAbsoluteUrl('/custom-scripts/custom.js');
}

/**
 * Fetches custom.js from the server to check whether it has any code. The renderer template
 * contains an empty custom.js, which DocC overrides if the documentation catalog has a custom.js
 * file, so documentation websites without custom scripts don't log a 404.
 * @returns {Promise<boolean>} Whether custom.js exists and isn't empty.
 */
async function fetchHasCustomScriptsEntryPoint() {
  const response = await fetch(customScriptsEntryPointUrl());
  if (!response.ok) {
    // If the file is absent, fail silently.
    return false;
  }
  return (await response.text()).trim() !== '';
}

/** A promise for whether there's a custom.js file, fetched once and then reused. */
let cachedHasCustomScriptsEntryPointPromise;

/**
 * Checks whether there's a custom.js file to run, only requesting the file once.
 * @returns {Promise<boolean>} Whether custom.js exists and isn't empty.
 */
function hasCustomScriptsEntryPoint() {
  if (!cachedHasCustomScriptsEntryPointPromise) {
    cachedHasCustomScriptsEntryPointPromise = fetchHasCustomScriptsEntryPoint().catch((error) => {
      // Don't cache the failure, so that the next new content tries again.
      cachedHasCustomScriptsEntryPointPromise = undefined;
      throw error;
    });
  }
  return cachedHasCustomScriptsEntryPointPromise;
}

/** The number of times that custom.js has been run. */
let runCount = 0;

/**
 * Gets the URL to run custom.js from.
 *
 * The browser runs a JavaScript module only once per URL. To avoid this for custom.js, we add (then
 * increment) a query to the URL on every run after the first. The modules that custom.js imports
 * still run only once, since their URLs don't change.
 * @returns {string}
 */
function urlForNextRun() {
  const url = customScriptsEntryPointUrl();
  const query = runCount > 0 ? `?run=${runCount}` : '';
  runCount += 1;
  return `${url}${query}`;
}

/**
 * Runs custom.js by adding a module script element for it to the document's head, and removes
 * the element once the script has run or failed to load.
 *
 * Unlike evaluating the script's source code with `eval` or `new Function`, this works on websites
 * whose Content Security Policy disallows `unsafe-eval`.
 * @returns {Promise<void>} A promise that resolves once the script has run, or rejects if it
 * fails to load.
 */
async function runCustomScriptsEntryPoint() {
  const scriptElement = document.createElement('script');
  scriptElement.type = 'module';
  scriptElement.src = urlForNextRun();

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

/**
 * Runs the custom scripts, starting from custom.js, if there is one, for a page's new content once
 * it has been rendered: both on the initial page load and each time the reader navigates to new
 * content.
 * @returns {Promise<void>}
 */
// eslint-disable-next-line import/prefer-default-export
export async function runCustomScriptsForNewContent() {
  if (await hasCustomScriptsEntryPoint()) {
    await runCustomScriptsEntryPoint();
  }
}
