// Compose the existing public static workbench and public historical comparison.
// The host and artifact builder share the explicit source allowlist; a directory
// listing can verify it but may never expand it.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat,open,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {build,PUBLIC_ARTIFACT_ASSET_NAMES,PUBLIC_ASSETS_FILE} from './build.mjs';
import {render} from '../analysis/view.mjs';
import {isMain} from '../src/is-main.mjs';

const names=[...PUBLIC_ARTIFACT_ASSET_NAMES].sort();

export async function sealArtifact(directory){
  if(!(await lstat(directory)).isDirectory())throw Error('INVALID_WORKBENCH_ARTIFACT_DIRECTORY');
  const entries=await readdir(directory,{withFileTypes:true});
  if(JSON.stringify(entries.map(x=>x.name).sort())!==JSON.stringify(names))
    throw Error('WORKBENCH_ARTIFACT_FILE_SET');
  if(entries.some(x=>!x.isFile()))throw Error('WORKBENCH_ARTIFACT_NOT_REGULAR');
  const sums=[];
  for(const name of names){
    const file=await open(join(directory,name),constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
    try{
      if(!(await file.stat()).isFile())throw Error('WORKBENCH_ARTIFACT_NOT_REGULAR');
      sums.push(createHash('sha256').update(await file.readFile()).digest('hex')+'  '+name);
    }finally{await file.close();}
  }
  await writeFile(join(directory,'SHA256SUMS'),sums.join('\n')+'\n',{flag:'wx'});
}

export async function buildArtifact(directory){
  await build(directory);
  await writeFile(join(directory,'comparison.html'),render(),{flag:'wx'});
  await sealArtifact(directory);
}

if(isMain(import.meta)){
  const args=process.argv.slice(2);
  // Package announces the exact tracked input to independent consumers.
  // A caller cannot substitute another file or a directory listing.
  if(args.length===3 && args[0]==='--manifest' && args[1]===PUBLIC_ASSETS_FILE)args.splice(0,2);
  if(args.length!==1 || args[0]==='--manifest')throw Error('usage: node workbench/artifact.mjs NEW_DIRECTORY');
  await buildArtifact(args[0]);
}
