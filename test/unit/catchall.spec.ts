import type { VueRoute } from '../../src'
import { addRoute, createRouter, findRoute } from 'rou3'
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter as createVueRouter } from 'vue-router'
import { compileFilePathMatcher, compileStringPathMatcher } from 'vue-router-5-6/unplugin'
import { buildTree, parsePath, toRegExp, toRou3, toVueRouter4, toVueRouterPath, toVueRouterSegment, vueRouterToRou3 } from '../../src'

const tree = (paths: string[]) => buildTree(paths)

/** Flatten routes into `[absolutePath, name]` pairs. */
function flatten(routes: VueRoute[], prefix = ''): [string, string | undefined][] {
  return routes.flatMap((route) => {
    const path = route.path.startsWith('/')
      ? route.path
      : `${prefix}/${route.path}`
    return [
      [path, route.name] as [string, string | undefined],
      ...flatten(route.children, path),
    ]
  })
}

function vueRouterResolve(path: string, url: string) {
  const router = createVueRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path,
        component: () => ({}),
      },
    ],
  })
  const resolved = router.resolve(url)
  return resolved.matched.length
    ? resolved.params
    : null
}

const files = [
  '[...slug].vue',
  'docs/[...slug].vue',
  'opt/[[...slug]].vue',
  'b/[...rest]/c.vue',
  'b2/[[...rest]]/c.vue',
  'z/[...p]-end.vue',
  'z2/[[...p]]-end.vue',
  'r/[slug]+.vue',
  'r2/[[slug]]+.vue',
]

describe('optional catch-alls', () => {
  it('keeps the default output identical for both forms', () => {
    expect(flatten(toVueRouter4(tree(files)))).toEqual([
      ['/b/:rest([^/]*)*/c', 'b-rest-c'],
      ['/b2/:rest([^/]*)*/c', 'b2-rest-c'],
      ['/z/:p([^/]*)*-end', 'z-p-end'],
      ['/z2/:p([^/]*)*-end', 'z2-p-end'],
      ['/r/:slug+', 'r-slug'],
      ['/r2/:slug*', 'r2-slug'],
      ['/docs/:slug(.*)*', 'docs-slug'],
      ['/opt/:slug(.*)*', 'opt-slug'],
      ['/:slug(.*)*', 'slug'],
    ])
  })

  it('matches like a catchall in toRou3', () => {
    const [required, optional] = toRou3(tree(['docs/[...slug].vue', 'opt/[[...slug]].vue']))
    expect(required!.path).toBe('/docs/:slug*')
    expect(optional!.path).toBe('/opt/:slug*')
    const router = createRouter<string>()
    addRoute(router, 'GET', optional!.path, optional!.file)
    expect(findRoute(router, 'GET', '/opt')?.data).toBe('opt/[[...slug]].vue')
    expect(findRoute(router, 'GET', '/opt/a/b')?.params).toEqual({ slug: 'a/b' })
    expect(() => toRou3(tree(['[[...slug]]/suffix.vue']))).toThrow('only supports catchall parameters at the end of a route')
  })

  it('matches like a catchall in toRegExp', () => {
    const [route] = toRegExp(tree(['opt/[[...slug]].vue']))
    expect('/opt/a/b'.match(route!.pattern)?.groups).toEqual({ slug: 'a/b' })
    expect('/opt'.match(route!.pattern)?.groups).toEqual({ slug: undefined })
    expect('/other'.match(route!.pattern)).toBeNull()
  })

  it('keeps sibling required and optional catch-alls as separate routes', () => {
    const routes = toVueRouter4(tree(['docs/[...slug].vue', 'docs/[[...slug]].vue']), { catchall: 'single' })
    expect(routes.map(route => [route.path, route.file])).toEqual([
      ['/docs/:slug(.*)', 'docs/[...slug].vue'],
      ['/docs/:slug(.*)?', 'docs/[[...slug]].vue'],
    ])
  })
})

describe('catchall: single', () => {
  it('emits single string catch-alls', () => {
    expect(flatten(toVueRouter4(tree(files), { catchall: 'single' }))).toEqual([
      ['/r/:slug+', 'r-slug'],
      ['/r2/:slug*', 'r2-slug'],
      ['/b/:rest(.*)/c', 'b-rest-c'],
      ['/b2/:rest(.*)?/c', 'b2-rest-c'],
      ['/docs/:slug(.*)', 'docs-slug'],
      ['/opt/:slug(.*)?', 'opt-slug'],
      ['/z/:p(.*)-end', 'z-p-end'],
      ['/z2/:p(.*)?-end', 'z2-p-end'],
      ['/:slug(.*)', 'slug'],
    ])
  })

  it('nests children under a catch-all parent', () => {
    const routes = toVueRouter4(tree(['n/[...rest].vue', 'n/[...rest]/c.vue']), { catchall: 'single' })
    expect(flatten(routes)).toEqual([
      ['/n/:rest(.*)', 'n-rest'],
      ['/n/:rest(.*)/c', 'n-rest-c'],
    ])
  })

  it('orders catch-alls after other params', () => {
    const routes = toVueRouter4(tree([
      '[...catch].vue',
      '[[opt]].vue',
      '[slug].vue',
      'static.vue',
    ]), { catchall: 'single' })
    expect(routes.map(route => route.path)).toEqual([
      '/static',
      '/:slug()',
      '/:opt?',
      '/:catch(.*)',
    ])
  })

  it('does not reuse cached routes from another catchall mode', () => {
    const t = tree(['docs/[...slug].vue'])
    expect(toVueRouter4(t)[0]!.path).toBe('/docs/:slug(.*)*')
    expect(toVueRouter4(t, { catchall: 'single' })[0]!.path).toBe('/docs/:slug(.*)')
    expect(toVueRouter4(t)[0]!.path).toBe('/docs/:slug(.*)*')
  })

  it('converts segments and paths', () => {
    const [docs, opt, mid] = parsePath(['docs/[...slug].vue', 'opt/[[...slug]].vue', 'b/[[...rest]]/c.vue'])
    expect(toVueRouterSegment(docs!.segments[1]!, { catchall: 'single', hasSucceeding: true })).toBe(':slug(.*)')
    expect(toVueRouterSegment(opt!.segments[1]!, { catchall: 'single' })).toBe(':slug(.*)?')
    expect(toVueRouterSegment(opt!.segments[1]!)).toBe(':slug(.*)*')
    expect(toVueRouterPath(mid!.segments, { catchall: 'single' })).toBe('/b/:rest(.*)?/c')
    expect(toVueRouterPath(mid!.segments)).toBe('/b/:rest([^/]*)*/c')
  })

  it('compiles to the same matcher as vue-router file-based routing', () => {
    const cases = [
      ...files,
      'a-[...p].vue',
      'a-[[...p]].vue',
      '[[...slug]].vue',
      'x/[id]/[[...slug]].vue',
    ]
    for (const file of cases) {
      const path = toVueRouterPath(parsePath([file])[0]!.segments, { catchall: 'single' })
      const expected = compileFilePathMatcher(file.replace(/\.vue$/, ''))
      const actual = compileStringPathMatcher(path)
      expect({ code: actual.code, params: actual.params }, `${file} -> ${path}`).toEqual({ code: expected.code, params: expected.params })
    }
  })

  it('resolves catch-alls as one string param', () => {
    const route = (file: string) => toVueRouter4(tree([file]), { catchall: 'single' })[0]!.path

    const docs = route('docs/[...slug].vue')
    expect(vueRouterResolve(docs, '/docs/a/b')).toEqual({ slug: 'a/b' })
    expect(vueRouterResolve(docs, '/docs')).toBeNull()

    const opt = route('docs/[[...slug]].vue')
    expect(vueRouterResolve(opt, '/docs/a/b')).toEqual({ slug: 'a/b' })
    expect(vueRouterResolve(opt, '/docs')).toEqual({})

    const mid = route('b/[[...rest]]/c.vue')
    expect(vueRouterResolve(mid, '/b/x/y/c')).toEqual({ rest: 'x/y' })
    expect(vueRouterResolve(mid, '/b/c')).toEqual({})

    expect(vueRouterResolve(route('b/[...rest]/c.vue'), '/b/c')).toBeNull()
  })
})

describe('vueRouterToRou3 with single catch-alls', () => {
  it('converts terminal catch-alls', () => {
    expect(vueRouterToRou3('/docs/:slug(.*)?')).toEqual({
      patterns: ['/docs/:slug(.*)'],
      issues: [],
    })
    expect(vueRouterToRou3('/:slug(.*)')).toEqual({
      patterns: ['/:slug(.*)'],
      issues: [],
    })
    expect(vueRouterToRou3('/:slug(.*)?')).toEqual({
      patterns: ['/:slug(.*)'],
      issues: [],
    })
  })

  it('converts a required terminal catch-all', () => {
    const { patterns, issues } = vueRouterToRou3('/docs/:slug(.*)')
    expect(patterns).toEqual(['/docs/:slug(.*)'])
    expect(issues).toEqual([])

    const router = createRouter()
    addRoute(router, 'GET', patterns[0]!, true)
    expect(findRoute(router, 'GET', '/docs/a/b')?.params).toEqual({ slug: 'a/b' })
  })

  it('converts mid-path catch-alls', () => {
    expect(vueRouterToRou3('/b/:rest(.*)/c')).toEqual({
      patterns: ['/b/:rest(.*)/c'],
      issues: [],
    })
    expect(vueRouterToRou3('/b/:rest(.*)?/c')).toEqual({
      patterns: ['/b/c', '/b/:rest(.*)/c'],
      issues: [],
    })
    expect(vueRouterToRou3('/z/:p(.*)-end')).toEqual({
      patterns: ['/z/:p(.*)-end'],
      issues: [],
    })
    expect(vueRouterToRou3('/z/:p(.*)?-end')).toEqual({
      patterns: ['/z/:p(.*)-end'],
      issues: [],
    })
  })

  it('matches an empty optional catch-all before another segment', () => {
    for (const path of ['/b/:rest(.*)?/c', '/b/:rest([^/]*)*/c']) {
      const router = createRouter()
      for (const pattern of vueRouterToRou3(path).patterns)
        addRoute(router, 'GET', pattern, pattern)
      expect(findRoute(router, 'GET', '/b/c'), path).toBeTruthy()
      expect(findRoute(router, 'GET', '/b/x/y/c')?.params, path).toEqual({ rest: 'x/y' })
    }
  })

  it('collapses catch-alls', () => {
    for (const path of ['/docs/:slug(.*)', '/docs/:slug(.*)?'])
      expect(vueRouterToRou3(path, { collapse: true }).patterns).toEqual(['/docs/**'])
    for (const path of ['/b/:rest(.*)/c', '/b/:rest(.*)?/c'])
      expect(vueRouterToRou3(path, { collapse: true }).patterns).toEqual(['/b/**'])
    expect(vueRouterToRou3('/:slug(.*)', { collapse: true }).patterns).toEqual(['/**'])
  })
})
