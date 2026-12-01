import {cp,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)), out=path.join(root,'dist/site');
await mkdir(out,{recursive:true});
for(const dir of ['src/core','src/web','examples','docs/media']) await cp(path.join(root,dir),path.join(out,dir),{recursive:true});
await writeFile(path.join(out,'index.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Caption Review Studio</title><meta http-equiv="refresh" content="0; url=src/web/index.html"><a href="src/web/index.html">Open Caption Review Studio</a></html>');
await writeFile(path.join(out,'.nojekyll'),'');
console.log('Built dist/site');
