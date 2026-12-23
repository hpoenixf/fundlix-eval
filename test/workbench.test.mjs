import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../workbench/build.mjs';
const exec=promisify(execFile),cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
const call=async(...args)=>(await exec(process.execPath,[cli,...args])).stdout;
async function workspace(t){
  const dir=await mkdtemp(join(tmpdir(),'fundlix-eval-workbench-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const out=join(dir,'public');await build(out);return {dir,out};
}
test('served workbench uses only named public assets; no uploads or remote resources', async t=>{
  const {out}=await workspace(t);
  assert.deepEqual((await readdir(out)).sort(),['app.mjs','browser-plan.mjs','evaluate.mjs','index.html','packets.mjs','scored-plan.mjs','selection-plan.mjs','style.css']);
  for(const name of ['scored-plan','selection-plan','evaluate'])assert.deepEqual(await readFile(join(out,name+'.mjs')),await readFile(new URL('../src/'+name+'.mjs',import.meta.url)));
  const html=await readFile(join(out,'index.html'),'utf8');
  assert.match(html,/connect-src 'none'/);assert.match(html,/form-action 'none'/);assert.doesNotMatch(html,/https?:\/\//);
  await assert.rejects(build(out),{code:'EEXIST'});
});
test('GUI and installed-command entry produce the same frozen selection, scoped JSON and Markdown bytes', async t=>{
  const {dir,out}=await workspace(t);
  const gui=await import(pathToFileURL(join(out,'browser-plan.mjs')));
  const {default:packets}=await import(pathToFileURL(join(out,'packets.mjs')));
  for(const packet of packets) {
    const book=packet.book, cases=join(dir,'book.json'), strataFile=join(dir,'strata.json'), selectionFile=join(dir,'selection.json'), answersFile=join(dir,'answers.json');
    await writeFile(cases,JSON.stringify(book));
    for(const count of [1,book.cases.length]){
      const seed='operator-demo.1',strata={schema:'fundlix-eval-strata@1',strata:[{id:'workbench',count,candidates:book.cases.map(c=>c.id)}]};
      const {selection,plan}=await gui.freeze(book,strata,seed);
      await writeFile(strataFile,JSON.stringify(strata));
      const cliSelection=await call('batch','freeze',cases,strataFile,seed);
      assert.equal(gui.selectionJson(selection),cliSelection);await writeFile(selectionFile,cliSelection);
      // Reopen the CLI's original selection file. Do not generate a new unrelated sample.
      const readback=await gui.reopen(book,JSON.parse(await readFile(selectionFile,'utf8')));
      assert.deepEqual(readback.plan,plan);
      const changed=structuredClone(book); changed.cases[0].prompt+=' changed';
      await assert.rejects(gui.reopen(changed,selection),/FROZEN_SELECTION_MISMATCH/);
      assert.deepEqual(gui.questions(plan.book),JSON.parse(await call('questions',cases,selectionFile)));
      for(const [i,{data}] of packet.samples.entries()) {
        const chosen=new Set(plan.book.cases.map(c=>c.id)),answers={...data,answers:data.answers.filter(a=>chosen.has(a.caseId))};
        const reportDir=join(dir,packet.id+'-'+count+'-'+i);await writeFile(answersFile,JSON.stringify(answers));
        const score=gui.scorePlan(plan,answers);await call('evaluate',cases,answersFile,reportDir,selectionFile);
        assert.equal(await readFile(join(reportDir,'result.json'),'utf8'),JSON.stringify(score.receipt,null,2)+'\n');
        assert.equal(await readFile(join(reportDir,'result.md'),'utf8'),score.markdown);
        assert.equal(score.receipt.scope.releaseEligible,false);
        if(packet.id==='starter'&&count===book.cases.length)assert.deepEqual(score.report.summary,{total:6,pass:1,fail:1,blocked:1,unscored:3});
      }
    }
    const tooMany={schema:'fundlix-eval-strata@1',strata:[{id:'workbench',count:book.cases.length+1,candidates:book.cases.map(c=>c.id)}]};
    await assert.rejects(gui.freeze(book,tooMany,'bad'),/MISSING_STRATUM_COVERAGE/);
  }
});
