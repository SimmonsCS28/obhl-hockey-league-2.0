import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../src/', import.meta.url);
const files = readdirSync(root, { recursive: true }).filter(name => name.endsWith('.css')).map(name => name.replaceAll('\\', '/'));
/** [selector, declarations] for every rule, with the selectors of a shared rule split up. */
const rules = files.flatMap(name => [...readFileSync(new URL(name, root), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .flatMap(([, selectors, body]) => selectors.split(',').map(selector => [`${name} ${selector.trim()}`, body])));

test('a yellow button stays yellow when it is pointed at', () => {
    // --obi-accent-hover is a 5% tint for rows and menus. On a yellow button it leaves dark text on a dark page.
    const yellow = new Set(rules.filter(([, body]) => /background(-color)?:\s*var\(--obi-accent\)/.test(body)).map(([selector]) => selector));
    assert.ok(yellow.size > 20, 'found the yellow buttons');
    const faded = rules.filter(([selector, body]) => /:hover/.test(selector) && /background(-color)?:\s*var\(--obi-accent-hover/.test(body)
        && yellow.has(selector.replace(/:hover|:not\(:disabled\)/g, '')));
    assert.deepEqual(faded.map(([selector]) => selector), []);
});
