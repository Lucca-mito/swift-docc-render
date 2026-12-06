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
 * Gets the URL of the custom script.
 * @returns {string} The absolute URL of the custom script, accounting for baseURL.
 */
function customScriptUrl() {
  return resolveAbsoluteUrl('/custom-scripts/custom.js');
}

/**
 * Fetches the custom script from the server to check whether it has any code. The renderer
 * template contains an empty custom script, which DocC overrides if the documentation catalog
 * has a custom script, so documentation websites without a custom script don't log a 404.
 * @returns {Promise<boolean>} Whether the custom script exists and isn't empty.
 */
async function fetchHasCustomScript() {
  const response = await fetch(customScriptUrl());
  if (!response.ok) {
    // If the file is absent, fail silently.
    return false;
  }
  return (await response.text()).trim() !== '';
}

/** A promise for whether there's a custom script, fetched once and then reused. */
let cachedHasCustomScriptPromise;

/**
 * Checks whether there's a custom script to run, only requesting the file once.
 * @returns {Promise<boolean>} Whether the custom script exists and isn't empty.
 */
function hasCustomScript() {
  if (!cachedHasCustomScriptPromise) {
    cachedHasCustomScriptPromise = fetchHasCustomScript().catch((error) => {
      // Don't cache the failure, so that the next new content tries again.
      cachedHasCustomScriptPromise = undefined;
      throw error;
    });
  }
  return cachedHasCustomScriptPromise;
}

/** The number of times that the custom script has been run. */
let runCount = 0;

/**
 * Gets the URL to run the custom script from.
 *
 * The browser runs a JavaScript module only once per URL, so every run after the first adds a
 * query to the URL. The modules that the custom script imports still run only once, since their
 * URLs don't change.
 * @returns {string}
 */
function urlForNextRun() {
  const url = customScriptUrl();
  const query = runCount > 0 ? `?run=${runCount}` : '';
  runCount += 1;
  return `${url}${query}`;
}

/**
 * Runs the custom script by adding a module script element for it to the document's head, and
 * removes the element once the script has run or failed to load.
 *
 * Unlike evaluating the script's source code with `eval` or `new Function`, this works on websites
 * whose Content Security Policy disallows `unsafe-eval`.
 * @returns {Promise<void>} A promise that resolves once the script has run, or rejects if it
 * fails to load.
 */
async function runCustomScript() {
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
 * Runs the custom script, if there is one, for a page's new content once it has been rendered:
 * both on the initial page load and each time the reader navigates to new content.
 * @returns {Promise<void>}
 */
// eslint-disable-next-line import/prefer-default-export
export async function runCustomScriptsForNewContent() {
  if (await hasCustomScript()) {
    await runCustomScript();
  }
}
