import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
await build({entryPoints:['client.mjs'],outfile:'phone.js',target:['safari16','chrome108'],bundle:true,platform:'browser',legalComments:'inline',minify:true,charset:'utf8'});
