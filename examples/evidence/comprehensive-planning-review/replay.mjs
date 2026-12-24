// Third independent #236 authored planning batch; use the same Eval core.
import {createReviewControls,runReviewCli} from '../comprehensive-controls.mjs';
import {isMain} from '../../../src/is-main.mjs';

import {readFileSync} from 'node:fs';
const documents=JSON.parse(readFileSync(new URL('source-material.json',import.meta.url)));
const study=createReviewControls(import.meta.url,{
  sourcesForTask(read,hash,task,mode){
    const group=documents.tasks[task.id];
    if(!group||group.sourceGroup!==task.sourceGroup||group.asOf!==task.asOf)throw Error('PLANNING_SOURCE_CHANGED');
    return group.documents.map(doc=>{
      const missing=mode==='partial'&&doc.id===group.missing;
      const text=missing?null:doc.text;
      return {id:doc.id,title:doc.title,revision:doc.revision,publishedAt:doc.publishedAt,
        availability:missing?'missing':'present',sha256:missing?null:hash(text),text};
    });
  },
  extraPins:(read,hash)=>({sourceMaterialSha256:hash(read('source-material.json')),
    planningCoreReferenceSha256:hash(read('planning-core-reference.json'))}),
  highRisk:id=>['restricted','timing','pause-boundary','cash-condition','not-invent'].includes(id)
});
export const packet=study.packet,replay=study.replay;
if(isMain(import.meta))runReviewCli(study,process.argv.slice(2));
