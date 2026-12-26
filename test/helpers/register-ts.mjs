/**
 * Main-thread registration helper for the test loader. Preloaded with
 * `node --import <this file>` (or via NODE_OPTIONS) before `--test`.
 */
import { register } from 'node:module';

register('./ts-loader.mjs', import.meta.url);
