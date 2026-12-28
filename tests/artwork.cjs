// Node-only checks for the offline skill illustrations. Run with node tests/artwork.cjs.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const window = {};
runInNewContext(readFileSync(join(__dirname, '../web/artwork.js'), 'utf8'), { window });
const { choose, svg, names } = window.SkillArt;
const examples = {
  'Accessibility audit': 'access',
  'review-pull-request': 'review',
  'postgres-backup': 'migration',
  API_design: 'api',
  'debug-production': 'debug',
  'generate-changelog': 'notes',
  testPlan: 'tests',
  'performance-audit': 'speed',
  impeccable: 'design',
  APIClient: 'api',
  'frontend-polish': 'frontend',
  'github-actions': 'deploy',
  'meeting notes': 'calendar',
  'React Native': 'mobile',
  IMAGE_GENERATION: 'image',
  'web-search': 'web',
  ＰＤＦ: 'docs',
  'my-custom-skill': 'other',
  'remainder main plain': 'other', // No false match for AI.
  preview: 'other',
  'my-custom-work': 'other',
  '': 'other',
};
for (const [name, id] of Object.entries(examples)) assert.equal(choose(name), id, name);
assert.equal(choose(null), 'other');
assert.equal(choose('debug', 'review'), 'review');
assert.equal(choose('debug', 'other'), 'other');
for (const bad of [
  'constructor',
  '__proto__',
  'toString',
  '<img src=x onerror=alert(1)>',
  ['debug'],
  null,
  undefined,
]) {
  assert.equal(choose('release-notes', bad), 'notes');
  assert.equal(svg(bad), svg('other'));
  assert.equal(svg(bad, true), svg('other', true));
}
const keys = Object.keys(names);
assert.ok(keys.length >= 40);
for (const small of [true, false]) {
  const images = new Set();
  for (const key of keys) {
    assert.equal(choose('unmatched', key), key);
    const image = svg(key, small);
    assert.ok(image.startsWith('<svg class="' + (small ? 'skill-glyph' : 'skill-art') + '"'));
    assert.ok(image.includes('aria-hidden="true"'));
    assert.match(image, /stroke="currentColor"/);
    assert.doesNotMatch(image, /undefined|NaN|<script|<image|<foreignObject|href=|style=|art-open/);
    assert.ok(image.endsWith('</svg>'));
    assert.ok(!images.has(image), key + ' needs unique artwork');
    images.add(image);
    if (small) assert.equal(svg(key, true, true), image);
    else {
      assert.match(image, /class="art-/);
      assert.match(svg(key, false, true), /class="skill-art art-open"/);
      assert.ok(image.includes('--art-paper'));
    }
  }
}
console.log('Verified ' + keys.length + ' offline artwork pairs and name matching.');
