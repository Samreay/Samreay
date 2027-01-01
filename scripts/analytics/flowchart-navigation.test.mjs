import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inferMapStop } from '../../src/lib/flowchartNavigation.ts';

const canvas = { width: 1000, height: 600 };
const start = { x: 500, y: 300, zoom: 1 };
const end = { ...start, x: 200 };
const node = (x, y) => ({ x: x - 50, y: y - 30, w: 100, h: 60 });
const edge = { source: 'a', target: 'b' };

test('a drag can follow a visible edge off centre, including in reverse', () => {
  const nodes = new Map([['a', node(-300, 0)], ['b', node(0, 0)]]);
  assert.equal(inferMapStop(nodes, [edge], canvas, start, end), 'b');
  assert.equal(inferMapStop(nodes, [edge], canvas, end, start, 'b'), 'a');
  assert.equal(inferMapStop(nodes, [edge], canvas, start, { ...start, y: 100 }), undefined);
  assert.equal(inferMapStop(nodes, [edge], canvas, start, { ...end, zoom: 0.2 }), undefined);
});

test('parallel branches need a preceding stop to resolve an otherwise ambiguous drag', () => {
  const nodes = new Map([
    ['a', node(0, -100)],
    ['b', node(300, -100)],
    ['c', node(0, 100)],
    ['d', node(300, 100)],
  ]);
  const edges = [edge, { source: 'c', target: 'd' }];
  assert.equal(inferMapStop(nodes, edges, canvas, start, end), undefined);
  assert.equal(inferMapStop(nodes, edges, canvas, start, end, 'c'), 'd');
});
