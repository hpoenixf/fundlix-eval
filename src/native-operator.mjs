// Shared CLI transport and single-writer ownership. No scoring, dispatch
// policy, secret discovery or second executor. The caller owns native args,
// authorized environment and configured deadline.
import { execFile } from 'node:child_process';
import { mkdirSync, rmdirSync } from 'node:fs';

export function acquireWriter(path,busy='OPERATOR_WRITER_BUSY') {
  try { mkdirSync(path,{mode:0o700}); }
  catch(error) { if(error.code==='EEXIST')throw Error(busy);throw error; }
  return ()=>rmdirSync(path);
}
export async function nativeJson(repo,args,env,{signal,timeout,interrupted='OPERATOR_INTERRUPTED'}={}) {
  const ensure=()=>{if(signal?.aborted)throw Error(interrupted);};
  ensure();
  const stdout=await new Promise((resolve,reject)=>{
    const child=execFile(process.execPath,['src/research-cli.mjs',...args],{
      cwd:repo,env,encoding:'utf8',...(timeout===undefined?{}:{timeout}),
      killSignal:'SIGKILL',maxBuffer:4*1024*1024
    },(error,output)=>{
      signal?.removeEventListener('abort',abort);
      if(signal?.aborted)reject(Error(interrupted));
      else if(error)reject(error);
      else resolve(output);
    });
    child.stdin.end();
    const abort=()=>child.kill('SIGKILL');
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();
  });
  ensure();
  return JSON.parse(stdout);
}
