// Ember Ridge GP — make.fun entry program.
//
// Copies game/ and screenshots/ from beside this file into the output
// directory and writes /output/dossier.json with buildDossier from the
// vendored kit library. Outside the grader, MAKEFUN_OUTPUT_DIR stands in
// for /output.
//
// The output directory itself is owned by the sandbox: this program never
// removes, recreates, chmods or chowns it. It only clears the files and
// directories *inside* it, then writes fresh ones with default modes.

import { buildDossier } from './vendor/makefun-game.ts';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
} as const;

function repoRoot(): string {
  return dirname(fileURLToPath(import.meta.url));
}

function outputDir(): string {
  const env = process.env.MAKEFUN_OUTPUT_DIR;
  if (env !== undefined && env !== '') return env;
  return '/output';
}

function clearInside(dir: string): void {
  // Only ever touch entries inside dir, never dir itself.
  for (const name of readdirSync(dir)) {
    rmSync(join(dir, name), { recursive: true, force: true });
  }
}

function copyTree(src: string, dest: string): void {
  const info = statSync(src);
  if (!info.isDirectory()) {
    throw new Error(`expected a directory at ${src}`);
  }
  mkdirSync(dest, { recursive: true });
  cpSync(src, dest, { recursive: true, dereference: false });
}

function main(): void {
  const root = repoRoot();
  const out = outputDir();

  if (!existsSync(out) || !statSync(out).isDirectory()) {
    throw new Error(`output directory does not exist: ${out}`);
  }

  clearInside(out);

  const gameSrc = join(root, 'game');
  const shotsSrc = join(root, 'screenshots');
  if (!existsSync(gameSrc) || !statSync(gameSrc).isDirectory()) {
    throw new Error(`game/ not found beside main.ts: ${gameSrc}`);
  }
  if (!existsSync(shotsSrc) || !statSync(shotsSrc).isDirectory()) {
    throw new Error(`screenshots/ not found beside main.ts: ${shotsSrc}`);
  }

  copyTree(gameSrc, join(out, 'game'));
  copyTree(shotsSrc, join(out, 'screenshots'));

  const dossier = buildDossier(out, CAPS);
  writeFileSync(join(out, 'dossier.json'), dossier);

  const gameCount = readdirSync(join(out, 'game')).length;
  const shotCount = readdirSync(join(out, 'screenshots')).length;
  console.log(
    `ember-ridge-gp: wrote ${out} (game entries: ${gameCount}, screenshots: ${shotCount}, dossier bytes: ${dossier.length})`,
  );
}

main();
