import { describe, expect, it } from 'vitest'
import { blankBoard, boardSchema, type ArrowShape, type Shape } from '../src/shared/board'
import { followConnectors } from '../src/renderer/connectors'
import { poolLanes } from '../src/renderer/swimlanes'
import { diagramShapes, relayout, treeOf, treePlace } from '../src/renderer/layout/diagram-layout'
const ids = (prefix = 'n') => {
  let next = 0
  return () => `${prefix}${++next}`
}
const middle = (shape: Shape) => shape.x + shape.width / 2
const apart = (shapes: Shape[]) => {
  for (const a of shapes)
    for (const b of shapes)
      if (a !== b)
        expect(
          a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y,
        ).toBe(true)
}
const graph = (names: string, ...edges: string[]) => ({
  nodes: names.split('').map((id) => ({ id })),
  edges: edges.map((edge) => ({ from: edge[0], to: edge[1] })),
})

describe('tree layout', () => {
  it('sees a tree only in a single root with one parent for every other node', () => {
    expect(treeOf(graph('abcd', 'ab', 'ac', 'cd'))?.root).toBe('a')
    expect(treeOf(graph('a'))?.root).toBe('a')
    expect(treeOf(graph('abc', 'ab'))).toBeUndefined()
    expect(treeOf(graph('abcd', 'ab', 'ac', 'bd', 'cd'))).toBeUndefined()
    expect(treeOf(graph('abc', 'ab', 'bc', 'ca'))).toBeUndefined()
    expect(treeOf(graph('abcd', 'ab', 'cd', 'dc'))).toBeUndefined()
    expect(treeOf(graph('ab', 'ab', 'ab', 'aa', 'ax'))?.children.get('a')).toEqual(['b'])
  })

  it('centers every parent over its children and keeps subtrees apart', () => {
    const tree = treeOf(graph('abcdefg', 'ab', 'ac', 'ad', 'be', 'bf', 'dg'))!
    const wide = new Set(['a', 'g'])
    const { at, layers } = treePlace(tree, (id) => ({
      across: wide.has(id) ? 260 : 100,
      along: 60,
    }))
    expect(layers).toEqual([['a'], ['b', 'c', 'd'], ['e', 'f', 'g']])
    const mid = (id: string) => at.get(id)!.x + at.get(id)!.width / 2
    expect(mid('a')).toBe((mid('b') + mid('d')) / 2)
    expect(mid('b')).toBe((mid('e') + mid('f')) / 2)
    expect(mid('d')).toBe(mid('g'))
    for (const layer of layers) {
      expect(new Set(layer.map((id) => at.get(id)!.y)).size).toBe(1)
      layer.slice(1).forEach((id, index) => {
        const before = at.get(layer[index])!
        expect(at.get(id)!.x).toBeGreaterThanOrEqual(before.x + before.width + 56)
      })
    }
    expect(at.get('e')!.x - at.get('f')!.x).toBe(-156)
    expect(Math.min(...[...at.values()].map((box) => box.x))).toBe(0)
    expect(at.get('b')!.y).toBeGreaterThan(at.get('a')!.y + 60)
  })

  it('shifts children under a parent wider than all of them', () => {
    const tree = treeOf(graph('ab', 'ab'))!
    const { at } = treePlace(tree, (id) => ({ across: id === 'a' ? 300 : 100, along: 60 }))
    expect(at.get('a')!.x).toBe(0)
    expect(at.get('b')!.x).toBe(100)
  })
})

describe('re-layout of trees and pools', () => {
  const box = (id: string, x: number, y: number, width = 100): Shape => ({
    id,
    type: 'rectangle',
    x,
    y,
    width,
    height: 60,
    color: '#ffffff',
    text: id,
  })
  const link = (from: string, to: string): ArrowShape => ({
    id: `${from}-${to}`,
    type: 'arrow',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    color: '#253247',
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    from,
    to,
    route: 'elbow',
  })
  const pick = (shapes: Shape[], id: string) => shapes.find((shape) => shape.id === id)!

  it('lays a tree-shaped diagram out as a tree, keeping the order of siblings', () => {
    const before = followConnectors([
      box('boss', 400, 0, 240),
      box('right', 700, 130),
      box('left', 10, 260),
      box('leaf1', 300, 300),
      box('leaf2', 20, 500),
      link('boss', 'right'),
      link('boss', 'left'),
      link('left', 'leaf1'),
      link('left', 'leaf2'),
    ])
    const after = relayout(before, new Set(), 'down')
    const at = (id: string) => pick(after, id)
    expect(middle(at('left'))).toBe((middle(at('leaf1')) + middle(at('leaf2'))) / 2)
    expect(middle(at('boss'))).toBe((middle(at('left')) + middle(at('right'))) / 2)
    expect(at('leaf2').x).toBeLessThan(at('leaf1').x)
    expect(at('left').x).toBeLessThan(at('right').x)
    expect(at('left').y).toBe(at('right').y)
    expect(at('leaf1').y).toBe(at('leaf2').y)
    apart(after.filter((s) => s.type !== 'arrow'))
    expect(after).toEqual(followConnectors(after))
    // a layered layout would center the three rows on each other instead
    expect(middle(at('boss'))).not.toBe(middle(at('left')))
    expect(relayout(after, new Set(), 'down')).toBe(after)
  })

  it('keeps an elbow on its axis only while the two objects are apart along it', () => {
    const down = { ...link('a', 'b'), axis: 'vertical' as const }
    const route = (b: Shape) => {
      const [, arrow] = followConnectors([box('a', 0, 0), down, b])
      return (arrow as ArrowShape).points.map((p) => [arrow.x + p.x, arrow.y + p.y])
    }
    // far to the side but below: still leaves through the bottom
    expect(route(box('b', 600, 150))[0]).toEqual([50, 64])
    expect(route(box('b', 600, 150)).at(-1)).toEqual([650, 146])
    // level with it: nothing to run down to, so it leaves through the side
    expect(route(box('b', 600, 20))[0]).toEqual([104, 30])
    expect(
      boardSchema.parse({ ...blankBoard('x'), shapes: [box('a', 0, 0), box('b', 9, 99), down] }),
    ).toBeTruthy()
  })

  it('re-lays out a diagram in a pool inside its lanes and fits the lanes to it', () => {
    const diagram = {
      direction: 'right' as const,
      lanes: ['Customer', 'Sales', 'Warehouse'],
      nodes: [
        { id: 'a', text: 'Place order', lane: 'Customer' },
        { id: 'b', text: 'Check order', lane: 'Sales' },
        { id: 'c', text: 'Ship order', lane: 'Warehouse' },
        { id: 'd', text: 'Order closed', lane: 'Customer' },
      ],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'd' },
      ],
    }
    const inserted = diagramShapes(diagram, { x: 0, y: 0 }, ids())
    const named = (shapes: Shape[], text: string) =>
      shapes.find((shape) => 'text' in shape && shape.text === text)!
    const moved = followConnectors(
      inserted.map((shape) =>
        'text' in shape && shape.text === 'Check order'
          ? { ...shape, x: shape.x + 90, y: shape.y + 25 }
          : 'text' in shape && shape.text === 'Ship order'
            ? { ...shape, x: shape.x - 60 }
            : shape,
      ),
    )
    const after = relayout(moved, new Set())
    for (const text of ['Check order', 'Ship order', 'Place order', 'Order closed'])
      expect(named(after, text)).toMatchObject({
        x: named(inserted, text).x,
        y: named(inserted, text).y,
      })
    const lanes = poolLanes(after, after[0].group!)
    expect(lanes.map((lane) => [lane.y, lane.height, lane.width])).toEqual(
      poolLanes(inserted, inserted[0].group!).map((lane) => [lane.y, lane.height, lane.width]),
    )
    expect(boardSchema.parse({ ...blankBoard('x'), shapes: after })).toBeTruthy()
  })
})
