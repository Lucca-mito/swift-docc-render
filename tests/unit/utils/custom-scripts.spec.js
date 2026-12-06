/**
 * This source file is part of the Swift.org open source project
 *
 * Copyright (c) 2022 Apple Inc. and the Swift project authors
 * Licensed under Apache License v2.0 with Runtime Library Exception
 *
 * See https://swift.org/LICENSE.txt for license information
 * See https://swift.org/CONTRIBUTORS.txt for Swift project authors
*/

let runCustomScriptsForNewContent;

let fetchMock;

// Spy on document.head.appendChild to check which script elements are added, even after they're
// removed again.
const appendChildSpy = jest.spyOn(document.head, 'appendChild');

/**
 * Sets the response to fetching custom.js.
 * @param {object} response
 * @param {boolean} [response.ok]
 * @param {string} [response.text] The content of custom.js.
 */
function setCustomScriptsEntryPointResponse({ ok = true, text = '' } = {}) {
  fetchMock = jest.fn().mockResolvedValue({
    ok,
    text: jest.fn().mockResolvedValue(text),
  });
  window.fetch = fetchMock;
}

/**
 * Returns the script elements that were added to the document's head, in the order in which they
 * were added.
 * @returns {HTMLScriptElement[]}
 */
function addedScriptElements() {
  return appendChildSpy.mock.calls.map(([element]) => element);
}

/**
 * Waits for pending promises, like the mocked fetch of custom.js, to settle.
 * @returns {Promise<void>}
 */
function flushPromises() {
  return new Promise((resolve) => {
    setTimeout(resolve);
  });
}

/**
 * Runs the custom scripts for new content, simulating the added script element loading, since
 * jsdom doesn't load scripts.
 * @param {string} eventType The event to dispatch on the added script element.
 * @returns {Promise<void>}
 */
async function runForNewContent(eventType = 'load') {
  const scriptElementCount = addedScriptElements().length;
  const promise = runCustomScriptsForNewContent();
  await flushPromises();
  addedScriptElements().slice(scriptElementCount).forEach((element) => {
    element.dispatchEvent(new Event(eventType));
  });
  return promise;
}

describe('custom-scripts', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // The module caches whether there's a custom.js file, so load a fresh copy of it for each test.
    jest.resetModules();
    /* eslint-disable global-require */
    ({ runCustomScriptsForNewContent } = require('docc-render/utils/custom-scripts'));
    /* eslint-enable global-require */

    document.head.innerHTML = '';
  });

  describe('runCustomScriptsForNewContent', () => {
    it('runs custom.js as a module', async () => {
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await runForNewContent();

      expect(fetchMock).toHaveBeenCalledWith('http://localhost/custom-scripts/custom.js');
      const [scriptElement] = addedScriptElements();
      expect(addedScriptElements()).toHaveLength(1);
      expect(scriptElement.type).toBe('module');
      expect(scriptElement.src).toBe('http://localhost/custom-scripts/custom.js');
    });

    it('runs custom.js again from a new URL for each new content', async () => {
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await runForNewContent();
      await runForNewContent();
      await runForNewContent();

      // The browser runs a module only once per URL.
      expect(addedScriptElements().map(element => element.src)).toEqual([
        'http://localhost/custom-scripts/custom.js',
        'http://localhost/custom-scripts/custom.js?run=1',
        'http://localhost/custom-scripts/custom.js?run=2',
      ]);
      // custom.js is only fetched once to check whether it has any code.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('removes the script element once the script has run', async () => {
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await runForNewContent();

      expect(addedScriptElements()).toHaveLength(1);
      expect(document.head.querySelector('script')).toBeNull();
    });

    it('rejects and removes the script element if the script fails to load', async () => {
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await expect(runForNewContent('error')).rejects.toThrow(
        'Failed to load http://localhost/custom-scripts/custom.js.',
      );
      expect(document.head.querySelector('script')).toBeNull();
    });

    it('does nothing if custom.js is empty', async () => {
      setCustomScriptsEntryPointResponse({ text: '\n  \n' });

      await runForNewContent();
      await runForNewContent();

      expect(addedScriptElements()).toHaveLength(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does nothing if custom.js is absent', async () => {
      setCustomScriptsEntryPointResponse({ ok: false });

      await runForNewContent();

      expect(addedScriptElements()).toHaveLength(0);
    });

    it('fetches custom.js again after a failed fetch', async () => {
      window.fetch = jest.fn().mockRejectedValue(new Error('Network error'));

      await expect(runCustomScriptsForNewContent()).rejects.toThrow('Network error');

      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });
      await runForNewContent();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(addedScriptElements()).toHaveLength(1);
    });
  });
});
