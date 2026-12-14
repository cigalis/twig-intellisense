import * as path from 'node:path';

/** The part of `docker compose config --format json` that is read here. */
export interface ComposeConfig {
  services?: Record<string, { image?: string; volumes?: { type: string; source?: string; target: string }[] }>;
}

export interface Candidate {
  service: string;
  /** The project's folder in the container. */
  dir: string;
  /** "php" in the service or image name. */
  named: boolean;
}

/** The services that bind-mount the project folder, those named after PHP first. */
export function mountingServices(config: ComposeConfig, root: string, sep: string = path.sep): Candidate[] {
  const relative = sep === '/' ? path.posix.relative : path.win32.relative;
  const found = new Map<string, Candidate>();
  for (const [service, { image, volumes }] of Object.entries(config.services ?? {})) {
    for (const volume of volumes ?? []) {
      if (volume.type !== 'bind' || !volume.source) continue;
      const rel = relative(volume.source, root);
      if (rel === '..' || rel.startsWith(`..${sep}`) || /^[a-zA-Z]:|^[\\/]/.test(rel)) continue; // the project is not inside this mount
      const dir = path.posix.join(volume.target, rel.split(sep).join('/'));
      found.set(service, { service, dir, named: /php/i.test(`${service} ${image ?? ''}`) });
    }
  }
  return [...found.values()].sort((a, b) => Number(b.named) - Number(a.named));
}

/** Without asking the containers: the only service named after PHP (or named `php`), or the only one at all. */
export function guessByName(candidates: Candidate[]): Candidate | undefined {
  const named = candidates.filter((c) => c.named);
  if (named.length > 1) return named.find((c) => c.service === 'php');
  return named[0] ?? (candidates.length === 1 ? candidates[0] : undefined);
}

export const phpCommand = ({ service, dir }: Candidate) => ['docker', 'compose', 'exec', '-T', '-w', dir, service, 'php'];
