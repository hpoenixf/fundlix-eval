import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,readdir,rm,rename,symlink,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build,PUBLIC_WORKBENCH_ASSET_NAMES} from '../workbench/build.mjs';
import {buildArtifact,sealArtifact} from '../workbench/artifact.mjs';
import {render} from '../analysis/view.mjs';

async function workspace(t){
  const root=await mkdtemp(join(tmpdir(),'eval-public-artifact-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return join(root,'out');
}
const names=[...PUBLIC_WORKBENCH_ASSET_NAMES,'comparison.html'].sort();

test('the exact PR/main artifact entry seals the shared canonical asset set and comparison bytes',async t=>{
  const out=await workspace(t);await buildArtifact(out);
  assert.deepEqual((await readdir(out)).sort(),['SHA256SUMS',...names].sort());
  assert.equal(await readFile(join(out,'comparison.html'),'utf8'),render());
  const manifest=await readFile(join(out,'SHA256SUMS'),'utf8');
  const sums=await Promise.all(names.map(async name=>createHash('sha256').update(await readFile(join(out,name))).digest('hex')+'  '+name));
  assert.equal(manifest,sums.join('\n')+'\n');
  await assert.rejects(buildArtifact(out),{code:'EEXIST'});
  assert.equal(await readFile(join(out,'SHA256SUMS'),'utf8'),manifest,'do not replace a previous artifact');
});

test('missing, unexpected or nonregular files never expand or pass the strict artifact allowlist',async t=>{
  const out=await workspace(t);await build(out);
  await writeFile(join(out,'comparison.html'),render());
  await writeFile(join(out,'stray.json'),'synthetic unwanted file');
  await assert.rejects(sealArtifact(out),/WORKBENCH_ARTIFACT_FILE_SET/);
  await rm(join(out,'stray.json'));
  const name='environment-comparison.mjs',original=join(out,'..','original.mjs');
  await rename(join(out,name),original);
  await assert.rejects(sealArtifact(out),/WORKBENCH_ARTIFACT_FILE_SET/);
  await mkdir(join(out,name));
  await assert.rejects(sealArtifact(out),/WORKBENCH_ARTIFACT_NOT_REGULAR/);
  await rm(join(out,name),{recursive:true});
  // GitHub Actions runs Linux; Windows may disallow local symlink creation.
  if(process.platform!=='win32'){
    await symlink(original,join(out,name));
    await assert.rejects(sealArtifact(out),/WORKBENCH_ARTIFACT_NOT_REGULAR/);
    await rm(join(out,name));
  }
  await rename(original,join(out,name));
  assert.equal((await readdir(out)).includes('SHA256SUMS'),false);
  await sealArtifact(out);
  assert.equal((await readdir(out)).includes('SHA256SUMS'),true);
});
