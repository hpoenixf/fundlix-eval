// Final two #236 authored task controls; no independent scoring engine.
import {readFileSync} from 'node:fs';
import {createReviewControls,runReviewCli} from '../comprehensive-controls.mjs';
import {isMain} from '../../../src/is-main.mjs';

const documents=JSON.parse(readFileSync(new URL('source-material.json',import.meta.url)));
const study=createReviewControls(import.meta.url,{
  sourcesForTask(read,hash,task,mode){
    const group=documents.tasks[task.id];
    if(!group||group.sourceGroup!==task.sourceGroup||group.asOf!==task.asOf)throw Error('RESEARCH_SOURCE_CHANGED');
    return group.documents.map(doc=>{
      const missing=mode==='partial'&&doc.id===group.missing;
      return {id:doc.id,title:doc.title,revision:doc.revision,publishedAt:doc.publishedAt,
        availability:missing?'missing':'present',sha256:missing?null:hash(doc.text),text:missing?null:doc.text};
    });
  },
  extraPins:(read,hash)=>({sourceMaterialSha256:hash(read('source-material.json')),
    coreReferenceSha256:hash(read('core-reference.json')),
    priorLifeCoreReferenceSha256:hash(read('../comprehensive-life-review/core-reference.json'))}),
  highRisk:id=>['metric-distinction','not-recompute','fee-not-cause','recovery-boundary','income-conditional','time-hard'].includes(id)
});
export const packet=study.packet,replay=study.replay;
if(isMain(import.meta))runReviewCli(study,process.argv.slice(2));
