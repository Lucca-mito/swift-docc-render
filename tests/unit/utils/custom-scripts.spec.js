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

const pageIdentifierUrl = 'doc://org.swift.example/documentation/Example';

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
 * @param {object} [options]
 * @param {string} [options.eventType] The event to dispatch on the added script element.
 * @param {string} [options.url] The identifier of the page with the new content.
 * @returns {Promise<void>}
 */
async function runForNewContent({ eventType = 'load', url = pageIdentifierUrl } = {}) {
  const scriptElementCount = addedScriptElements().length;
  const promise = runCustomScriptsForNewContent(url);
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

      expect(fetchMock).toHaveBeenCalledWith('http://localhost/custom-scripts/org.swift.example/custom.js');
      const [scriptElement] = addedScriptElements();
      expect(addedScriptElements()).toHaveLength(1);
      expect(scriptElement.type).toBe('module');
      expect(scriptElement.src).toBe('http://localhost/custom-scripts/org.swift.example/custom.js');
    });

    it('runs custom.js again from a new URL for each new content', async () => {
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await runForNewContent();
      await runForNewContent();
      await runForNewContent();

      // The browser runs a module only once per URL.
      expect(addedScriptElements().map(element => element.src)).toEqual([
        'http://localhost/custom-scripts/org.swift.example/custom.js',
        'http://localhost/custom-scripts/org.swift.example/custom.js?run=1',
        'http://localhost/custom-scripts/org.swift.example/custom.js?run=2',
      ]);
      // custom.js is only fetched once to check whether it has any code.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('only runs the custom.js of the archive that the page belongs to', async () => {
      const otherUrl = 'doc://org.swift.other/tutorials/Other';
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await runForNewContent();
      await runForNewContent({ url: otherUrl });
      await runForNewContent();
      await runForNewContent({ url: otherUrl });

      expect(addedScriptElements().map(element => element.src)).toEqual([
        'http://localhost/custom-scripts/org.swift.example/custom.js',
        'http://localhost/custom-scripts/org.swift.other/custom.js',
        'http://localhost/custom-scripts/org.swift.example/custom.js?run=1',
        'http://localhost/custom-scripts/org.swift.other/custom.js?run=1',
      ]);
      // Each archive's custom.js is only fetched once.
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('supports percent-encoded archive identifiers', async () => {
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await runForNewContent({ url: 'doc://My%20Docs/documentation/Example' });

      expect(addedScriptElements().map(element => element.src)).toEqual([
        'http://localhost/custom-scripts/My%20Docs/custom.js',
      ]);
    });

    it('does nothing if the page has no archive identifier', async () => {
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await runForNewContent({ url: null });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(addedScriptElements()).toHaveLength(0);
    });

    it('removes the script element once the script has run', async () => {
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await runForNewContent();

      expect(addedScriptElements()).toHaveLength(1);
      expect(document.head.querySelector('script')).toBeNull();
    });

    it('rejects and removes the script element if the script fails to load', async () => {
      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });

      await expect(runForNewContent({ eventType: 'error' })).rejects.toThrow(
        'Failed to load http://localhost/custom-scripts/org.swift.example/custom.js.',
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

      await expect(runCustomScriptsForNewContent(pageIdentifierUrl)).rejects.toThrow('Network error');

      setCustomScriptsEntryPointResponse({ text: 'console.log("hello");' });
      await runForNewContent();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(addedScriptElements()).toHaveLength(1);
    });
  });
});
