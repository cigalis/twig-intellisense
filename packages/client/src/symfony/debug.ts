import * as path from 'node:path';
import type { Entry } from '../twig/core.ts';

/** What `debug:twig --format=json` tells about the project's Twig environment. */
export interface TwigEnvironment {
  filter: Entry[];
  function: Entry[];
  test: Entry[];
  globals: { name: string; value?: string }[];
  /** Template directories per namespace (`@Admin`, `@!WebProfiler`, `(None)` for names without one), as absolute paths. */
  loaderPaths: Record<string, string[]>;
}

export interface Route {
  name: string;
  path: string;
  /** `GET|HEAD`, or `ANY`. */
  methods: string;
  /** Path placeholders, with their default value: `slug`, `page = 1`. */
  parameters: string[];
}

interface DebugTwig {
  functions?: Record<string, string[] | null>;
  filters?: Record<string, string[] | null>;
  tests?: string[];
  globals?: Record<string, unknown>;
  loader_paths?: Record<string, string[]>;
}

const DESCRIPTION = "From the project's Twig environment.";

/**
 * Parses `debug:twig --format=json`. Loader paths inside the project are printed relative to it
 * (`templates`, `vendor/…`), so they are resolved against the host's `projectDir`, which also holds when the console runs in Docker.
 */
export function parseDebugTwig(json: string, projectDir: string): TwigEnvironment {
  const data = JSON.parse(json) as DebugTwig;
  // Arguments are `null` when unknown (`parent`, `raw`); filters omit the filtered value. `render_*` is a dynamic name.
  const callables = (list: Record<string, string[] | null> | undefined, format: (name: string, args: string) => string) =>
    Object.entries(list ?? {})
      .filter(([name]) => !name.includes('*'))
      .map(([name, args]) => ({ name, signature: format(name, args?.length ? `(${args.join(', ')})` : ''), description: DESCRIPTION }));
  const loaderPaths: Record<string, string[]> = {};
  for (const [namespace, dirs] of Object.entries(data.loader_paths ?? {})) {
    loaderPaths[namespace] = dirs.map((dir) => path.resolve(projectDir, dir));
  }
  return {
    filter: callables(data.filters, (name, args) => `value|${name}${args}`),
    function: callables(data.functions, (name, args) => `${name}${args || '()'}`),
    test: (data.tests ?? []).map((name) => ({ name, signature: `value is ${name}`, description: DESCRIPTION })),
    globals: Object.entries(data.globals ?? {}).map(([name, value]) => ({
      name,
      value: value === null || typeof value !== 'object' ? JSON.stringify(value)?.slice(0, 80) : undefined,
    })),
    loaderPaths,
  };
}

/** Parses `debug:router --format=json`. */
export function parseDebugRouter(json: string): Route[] {
  const data = JSON.parse(json) as Record<string, { path: string; method: string; defaults?: Record<string, unknown> }>;
  return Object.entries(data).map(([name, route]) => ({
    name,
    path: route.path,
    methods: route.method,
    parameters: routeParameters(route.path, route.defaults ?? {}),
  }));
}

/** Placeholders of a route path (`/blog/{slug}/{page}`), with the default value of the optional ones. */
export function routeParameters(routePath: string, defaults: Record<string, unknown>): string[] {
  return [...routePath.matchAll(/\{!?(\w+)[^}]*\}/g)].map(([, name]) =>
    Object.keys(defaults).includes(name) ? `${name} = ${JSON.stringify(defaults[name])}` : name,
  );
}

/** Built-in entries first, with their curated documentation, then the project's other ones. */
export function mergeEntries(core: Entry[], project: Entry[]): Entry[] {
  // debug:twig's arguments are unreliable for built-ins (`upper(string)`, `random(charset, …)`): keep the curated ones.
  const known = new Set(core.map((e) => e.name));
  return [...core, ...project.filter((e) => !known.has(e.name))];
}

/** Candidate files for a template name, in the order Twig's loader tries them. */
export function templatePaths(name: string, loaderPaths: Record<string, string[]>): string[] {
  const slash = name.startsWith('@') ? name.indexOf('/') : -1;
  const [namespace, rest] = slash > 0 ? [name.slice(0, slash), name.slice(slash + 1)] : ['(None)', name];
  if ((name.startsWith('@') && slash < 0) || !rest) return [];
  return (loaderPaths[namespace] ?? []).map((dir) => path.join(dir, rest));
}

/** Template names of a file: relative to the loader paths that hold it, else to its last `templates` folder. */
export function templateNames(file: string, loaderPaths: Record<string, string[]> = {}): string[] {
  const names = Object.entries(loaderPaths).flatMap(([namespace, dirs]) =>
    dirs.flatMap((dir) => {
      const relative = path.relative(dir, file);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return [];
      const name = relative.split(path.sep).join('/');
      return [namespace === '(None)' ? name : `${namespace}/${name}`];
    }),
  );
  const fallback = /^.*[\\/]templates[\\/](.+)$/.exec(file)?.[1].replace(/\\/g, '/');
  return names.length || !fallback ? names : [fallback];
}
