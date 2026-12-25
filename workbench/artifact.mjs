// Compose the existing public static workbench and public historical comparison.
// The host and artifact builder share the explicit source allowlist; a directory
// listing can verify it but may never expand it.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat,open,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {build,PUBLIC_WORKBENCH_ASSET_NAMES} from './build.mjs';
import {render} from '../analysis/view.mjs';
import {isMain} from '../src/is-main.mjs';

const names=[...PUBLIC_WORKBENCH_ASSET_NAMES,'comparison.html'].sort();
if(new Set(names).size!==names.length||names.some(name=>!/^[a-z0-9][a-z0-9.-]*$/.test(name)||name.toLowerCase()==='sha256sums'))
  throw Error('INVALID_WORKBENCH_ARTIFACT_ALLOWLIST');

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
  if(process.argv.length!==3)throw Error('usage: node workbench/artifact.mjs NEW_DIRECTORY');
  await buildArtifact(process.argv[2]);
}
