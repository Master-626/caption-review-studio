#!/usr/bin/env node
import {main} from '../src/node/cli.js';
main(process.argv.slice(2)).then(code=>{process.exitCode=code;}).catch(error=>{
  console.error('caption-review: '+error.message);
  process.exitCode=2;
});
