import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { color } from '../src/theme.mjs';

const source = new URL('../src/', import.meta.url);

test('phone colors match the website tokens', () => {
  const css = readFileSync(new URL('../../frontend/src/styles/theme.css', import.meta.url), 'utf8');
  const token = (name) => css.split('--obi-' + name + ':')[1]?.split(';')[0].trim();
  for (const [name, website] of Object.entries({
    bg: 'bg',
    elevated: 'bg-elevated',
    card: 'bg-card',
    raised: 'bg-deep-card',
    accent: 'accent',
    icy: 'icy',
    text: 'text',
    secondary: 'text-secondary',
    warning: 'warning',
    border: 'card-border',
    headerBorder: 'header-border',
  }))
    assert.equal(color[name], token(website), name);
});

test('screens take colors and weights from the theme so iPhone and Android stay alike', () => {
  for (const file of readdirSync(source).filter((name) => /\.jsx?$/.test(name))) {
    const text = readFileSync(new URL(file, source), 'utf8');
    assert.doesNotMatch(text, /fontWeight/, file + ' should use a font family from theme.mjs');
    assert.doesNotMatch(text, /'#[0-9a-f]{6}'/i, file + ' should use a color from theme.mjs');
  }
});
