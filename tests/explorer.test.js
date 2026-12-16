'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { deriveView } = require('../python-d3/static-model.js');
const base = require('../python-d3/data.json');
const update = require('../python-d3/updates.json');
const changed = new Set([...update.removed, ...update.works.map(w => w.id)]);
const collection = {
  meta: base.meta,
  works: base.works.filter(w => !changed.has(w.id)).concat(update.works),
  index: update.index,
};

test('opening map uses the saved team while the publication library stays complete', () => {
  const view = deriveView(collection);
  assert.equal(view.summary.records, update.total);
  assert.equal(view.graph.nodes.length, 22);
  assert.deepEqual(new Set(view.graph.nodes.map(n => n.id)), new Set(base.meta.roster));
  const full = deriveView(collection, {roster_only:false});
  assert.ok(full.graph.nodes.length > view.graph.nodes.length);
  assert.deepEqual(full.counts, view.counts);
  assert.deepEqual(full.matrix, view.matrix);
  assert.ok(view.graph.links.every(l => [l.source, l.target].every(n => base.meta.roster.includes(n))));
});

test('each topic matrix count opens exactly those publications', () => {
  for(const filters of [{}, {team:true, byline:true, y0:'2022', pdf:true}]) {
    const { works, matrix } = deriveView(collection,filters);
    for(const row of matrix.rows) {
      const matching = works.filter(w => w.themes.includes(row.theme));
      assert.equal(row.total,matching.length);
      matrix.types.forEach((t,i) => {
        const entries=matching.filter(w=>w.types.includes(t));
        assert.equal(row.cells[i],entries.length);
        if(entries.length){
          const target=deriveView(collection,{...filters,theme:row.theme,type:t});
          assert.deepEqual(target.works.map(w=>w.id),entries.map(w=>w.id));
        }
      });
    }
  }
});
