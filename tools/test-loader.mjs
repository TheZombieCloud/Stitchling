// node --import ./tools/test-loader.mjs: lets the unit tests run the real server code.
// '@devvit/web/server' resolves to an in-memory fake (tools/fake-devvit.ts), and relative
// imports without an extension resolve to their .ts file, as the bundler does.
import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(`
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const fake = new URL('./fake-devvit.ts', ${JSON.stringify(import.meta.url)}).href;
export async function resolve(spec, ctx, next) {
  if (spec === '@devvit/web/server') return { url: fake, shortCircuit: true };
  if ((spec.startsWith('./') || spec.startsWith('../')) && !/\\.[cm]?[jt]sx?$|\\.json$/.test(spec) && ctx.parentURL) {
    const url = new URL(spec + '.ts', ctx.parentURL);
    if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
  }
  return next(spec, ctx);
}`)
);
