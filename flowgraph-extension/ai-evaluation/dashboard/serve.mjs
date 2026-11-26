/* global process, console */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..'),evidence=path.join(root,'evidence','ai-evaluation');
const args=process.argv.slice(2);const port=Number(args.find(x=>x.startsWith('--port='))?.slice(7)??4177);
if(!Number.isInteger(port)||port<1||port>65535||args.some(x=>!x.startsWith('--port=')&&x!=='--no-open'))throw Error('Invalid dashboard arguments');
const origin='http://127.0.0.1:'+port;
const assets={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/styles.css':['styles.css','text/css; charset=utf-8']};
const ids=['planning-intent','tool-accuracy','self-healing','workflow-integrity','credit-budget','context-consistency'];
function readJson(relative){const file=path.join(evidence,relative);try{const base=fs.realpathSync(evidence),real=fs.realpathSync(file);if(!real.startsWith(base+path.sep)||fs.statSync(real).size>12*1024*1024)return null;return JSON.parse(fs.readFileSync(real,'utf8'));}catch{return null;}}
function report(mode){return readJson('phase3/'+mode+'/phase3-'+(mode==='live'?'live-api':mode)+'.json');}
function payload(){const cassettes={};for(const id of ids){const c=readJson('cassettes/mock/'+id+'.json');if(c?.source==='mock'&&c.scenarioId===id&&Array.isArray(c.entries))cassettes[id]={scenarioId:id,sha256:c.sha256,entries:c.entries.map(x=>({requestHash:x.requestHash,response:x.response}))};}return {mock:report('mock'),replay:report('replay'),live:report('live'),cassettes};}
const server=http.createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
 if(req.method!=='GET'||req.headers.host!=='127.0.0.1:'+port||(req.headers.origin&&req.headers.origin!==origin)||req.headers['sec-fetch-site']==='cross-site'){res.writeHead(403);res.end('Forbidden');return;}
 try{if(req.url==='/api/reports'){res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(payload()));return;}const asset=assets[req.url];if(!asset){res.writeHead(404);res.end('Not found');return;}res.setHeader('Content-Type',asset[1]);res.end(fs.readFileSync(path.join(here,asset[0])));}catch{res.writeHead(500);res.end('Evidence unavailable');}
});
server.on('error',()=>{console.error('Dashboard could not bind to loopback port '+port);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>{console.log('AI Evaluation dashboard: '+origin);if(args.includes('--no-open'))return;const [command,params]=process.platform==='win32'?['cmd.exe',['/d','/c','start','',origin]]:process.platform==='darwin'?['open',[origin]]:['xdg-open',[origin]];const child=spawn(command,params,{detached:true,stdio:'ignore',windowsHide:true});child.on('error',()=>console.log('Open '+origin+' manually.'));child.unref();});
