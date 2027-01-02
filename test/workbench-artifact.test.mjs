import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,readdir,rm,rename,symlink,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build,PUBLIC_WORKBENCH_ASSET_NAMES,publicAssetPlan} from '../workbench/build.mjs';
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
  for(const name of ['index.html','comparison.html']){
    const html=await readFile(join(out,name),'utf8');
    const header=html.split('</header>')[0];
    const stars=[...header.matchAll(/<a class="github-star" href="([^"]+)"[^>]*>/g)];
    assert.equal(stars.length,1,name);
    assert.equal(stars[0][1],'https://github.com/hpoenixf/fundlix-eval');
    assert.match(stars[0][0],/target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"/);
    assert.match(stars[0][0],/Fundlix Eval 点亮 Star/);
    assert.match(html,/default-src 'none'/);
    assert.doesNotMatch(header,/<(?:script|img|iframe)[^>]+(?:src|href)="https?:/i);
  }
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

test('the versioned public declaration drives the package and both entry points',async()=>{
  const rows=JSON.parse(await readFile(new URL('../workbench/public-assets.v1.json',import.meta.url),'utf8'));
  const declared=rows.map(row=>row.split('/')[1]).sort();
  assert.deepEqual(declared,names);
  assert(!PUBLIC_WORKBENCH_ASSET_NAMES.includes('comparison.html'));
  const revised=rows.filter(row=>row!=='workbench/style.css').concat('workbench/renamed.css','src/new.mjs');
  const plan=publicAssetPlan(revised);
  assert.deepEqual(plan.names.slice().sort(),revised.map(row=>row.split('/')[1]).sort());
  assert(!plan.names.includes('style.css'));
  for(const bad of [null,{},[],rows.filter(row=>row!=='workbench/index.html'),rows.filter(row=>row!=='generated/packets.mjs'),
    rows.filter(row=>row!=='generated/comparison.html'),...[
      null,{},['src/x.mjs'],'other/a.mjs','src/app.mjs','src/../hidden.mjs',
      'workbench/.env','workbench/operator/index.html','workbench/a..b.css',
      'workbench/private.json','workbench/app.mjs\n','generated/undeclared.mjs',
      'workbench/comparison.html','src/packets.mjs'
    ].map(row=>[...rows,row])]){
    assert.throws(()=>publicAssetPlan(bad),/INVALID_WORKBENCH_ARTIFACT_ALLOWLIST/);
  }
});

test('Package selects the reviewed manifest and rejects a replacement before writing',async t=>{
  const root=new URL('../',import.meta.url),out=await workspace(t);
  const command=['workbench/artifact.mjs','--manifest','workbench/public-assets.v1.json'];
  const workflow=await readFile(new URL('.github/workflows/package.yml',root),'utf8');
  assert(workflow.includes('node '+command.join(' ')+' "$RUNNER_TEMP/fundlix-eval-workbench"'));
  assert.throws(()=>execFileSync(process.execPath,[command[0],command[1],'other.json',out],
    {cwd:root,stdio:'pipe'}));
  await assert.rejects(readdir(out),{code:'ENOENT'});
  execFileSync(process.execPath,[...command,out],{cwd:root});
  assert.deepEqual((await readdir(out)).sort(),['SHA256SUMS',...names].sort());
});
