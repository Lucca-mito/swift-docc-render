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
 * Sets the response to fetching the custom script.
 * @param {object} response
 * @param {boolean} [response.ok]
 * @param {string} [response.text] The content of the custom script.
 */
function setCustomScriptResponse({ ok = true, text = '' } = {}) {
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
 * Waits for pending promises, like the mocked fetch of the custom script, to settle.
 * @returns {Promise<void>}
 */
function flushPromises() {
  return new Promise((resolve) => {
    setTimeout(resolve);
  });
}

/**
 * Runs the custom script for new content, simulating the added script element loading, since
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

    // The module caches whether there's a custom script, so load a fresh copy of it for each test.
    jest.resetModules();
    /* eslint-disable global-require */
    ({ runCustomScriptsForNewContent } = require('docc-render/utils/custom-scripts'));
    /* eslint-enable global-require */

    document.head.innerHTML = '';
  });

  describe('runCustomScriptsForNewContent', () => {
    it('runs the custom script as a module', async () => {
      setCustomScriptResponse({ text: 'console.log("hello");' });

      await runForNewContent();

      expect(fetchMock).toHaveBeenCalledWith('http://localhost/custom-scripts/custom.js');
      const [scriptElement] = addedScriptElements();
      expect(addedScriptElements()).toHaveLength(1);
      expect(scriptElement.type).toBe('module');
      expect(scriptElement.src).toBe('http://localhost/custom-scripts/custom.js');
    });

    it('runs the custom script again from a new URL for each new content', async () => {
      setCustomScriptResponse({ text: 'console.log("hello");' });

      await runForNewContent();
      await runForNewContent();
      await runForNewContent();

      // The browser runs a module only once per URL.
      expect(addedScriptElements().map(element => element.src)).toEqual([
        'http://localhost/custom-scripts/custom.js',
        'http://localhost/custom-scripts/custom.js?run=1',
        'http://localhost/custom-scripts/custom.js?run=2',
      ]);
      // The custom script is only fetched once to check whether it has any code.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('removes the script element once the script has run', async () => {
      setCustomScriptResponse({ text: 'console.log("hello");' });

      await runForNewContent();

      expect(addedScriptElements()).toHaveLength(1);
      expect(document.head.querySelector('script')).toBeNull();
    });

    it('rejects and removes the script element if the script fails to load', async () => {
      setCustomScriptResponse({ text: 'console.log("hello");' });

      await expect(runForNewContent('error')).rejects.toThrow(
        'Failed to load http://localhost/custom-scripts/custom.js.',
      );
      expect(document.head.querySelector('script')).toBeNull();
    });

    it('does nothing if the custom script is empty', async () => {
      setCustomScriptResponse({ text: '\n  \n' });

      await runForNewContent();
      await runForNewContent();

      expect(addedScriptElements()).toHaveLength(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does nothing if the custom script is absent', async () => {
      setCustomScriptResponse({ ok: false });

      await runForNewContent();

      expect(addedScriptElements()).toHaveLength(0);
    });

    it('fetches the custom script again after a failed fetch', async () => {
      window.fetch = jest.fn().mockRejectedValue(new Error('Network error'));

      await expect(runCustomScriptsForNewContent()).rejects.toThrow('Network error');

      setCustomScriptResponse({ text: 'console.log("hello");' });
      await runForNewContent();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(addedScriptElements()).toHaveLength(1);
    });
  });
});
