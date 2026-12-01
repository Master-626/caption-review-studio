import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {spawn} from 'node:child_process';
const root=fileURLToPath(new URL('../../',import.meta.url));
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.srt':'text/plain; charset=utf-8','.vtt':'text/vtt; charset=utf-8'};
export async function serve(port=4173, openBrowser=false) {
  const server=createServer(async (req,res)=>{
    const end=(code,msg)=>{res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8'});res.end(msg);};
    if(!['GET','HEAD'].includes(req.method)) return end(405,'Read-only studio');
    if(req.headers.host!==('127.0.0.1:'+server.address().port) && req.headers.host!==('localhost:'+server.address().port)) return end(403,'Loopback host only');
    let p;
    try {p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);} catch {return end(400,'Invalid URL');}
    if(p==='/'){res.writeHead(302,{Location:'./src/web/index.html'});return res.end();}
    // A narrow asset surface: never serve the shell working directory or imports.
    if(!/^\/(?:src\/(?:core|web)\/[\w-]+\.(?:js|css|html|svg)|examples\/[\w.-]+\.(?:srt|vtt))$/.test(p)) return end(404,'Unknown studio asset');
    try {
      const data=await readFile(path.join(root,...p.slice(1).split('/')));
      res.writeHead(200,{'Content-Type':mime[path.extname(p)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"});
      res.end(req.method==='HEAD'?undefined:data);
    } catch {end(404,'Unknown studio asset');}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  const url='http://127.0.0.1:'+server.address().port+'/src/web/index.html';
  console.log('Caption Review Studio: '+url+'\nLocal files stay in your browser. Stop with Ctrl+C.');
  if(openBrowser) {
    const [cmd,args]=process.platform==='win32'?['rundll32.exe',['url.dll,FileProtocolHandler',url]]:
      process.platform==='darwin'?['open',[url]]:['xdg-open',[url]];
    const child=spawn(cmd,args,{windowsHide:true,stdio:'ignore',detached:true});
    child.once('error',()=>console.error('Open the printed address in your browser.'));child.unref();
  }
  return server;
}
