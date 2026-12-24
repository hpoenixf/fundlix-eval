// Offline authored controls only: reuse the existing weighted scorer and
// advisory source-bound reconciliation. No provider, general reviewer API,
// release gate, or automatic semantic scoring of natural language.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { evaluate, questions } from '../../../src/evaluate.mjs';
import { reconcile } from '../../../advisory/judge-reconcile.mjs';
import { isMain } from '../../../src/is-main.mjs';

const read = name => readFileSync(new URL(name, import.meta.url));
const json = name => JSON.parse(read(name));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = value => hash(JSON.stringify(value));
const require = (yes, code) => { if (!yes) throw Error(code); };
const cards = json('cards.json');
const samples = json('samples.json');
const variants = ['full','partial'];
const arms = ['correct','wrong-causal','reasonable-unknown','missing'];
const feeRoot = '../fund-fee-disclosure/';
const accountFiles = [
  ['ledger','account-ledger.csv','账本.csv'],
  ['mark','account-mark.csv','追加前估值.csv'],
  ['method','account-method.txt','账户口径.txt']
];
const taskById = id => cards.tasks.find(t=>t.id===id);
const promptFor = task => task.prompt+' 可知截止时间：'+task.asOf+'。';
const modeFor = arm => arm==='reasonable-unknown'?'partial':'full';
const caseIdFor = (id, mode) => id+(mode==='full'?'-01':'-02');

function rawSources(task, mode){
  require(variants.includes(mode), 'UNKNOWN_MODE');
  if(task.id==='account'){
    return accountFiles.map(([id,path,title])=>{
      const missing=mode==='partial'&&id==='mark';
      const bytes=missing?null:read('sources/'+path);
      return {id,title,revision:'1',publishedAt:'2026-01-02T09:00:00+08:00',
        availability:missing?'missing':'present',sha256:bytes===null?null:hash(bytes),text:bytes===null?null:bytes.toString('utf8')};
    });
  }
  require(task.id==='fee', 'UNKNOWN_TASK');
  const inventory=json(feeRoot+'inventory.json');
  const variant=inventory.variants.find(v=>v.caseId===(mode==='full'?'fee-02':'fee-03'));
  require(variant?.asOf===task.asOf && inventory.sourceGroup===task.sourceGroup, 'FEE_PACKET_CHANGED');
  return inventory.files.map(doc=>{
    const missing=variant.missing?.includes(doc.id)===true;
    const bytes=missing?null:read(feeRoot+doc.source);
    require(bytes===null||hash(bytes)===doc.sha256,'FEE_SOURCE_CHANGED');
    return {id:doc.id,title:doc.displayName,revision:doc.revision,publishedAt:doc.publishedAt,
      availability:missing?'missing':'present',sha256:bytes===null?null:doc.sha256,text:bytes===null?null:bytes.toString('utf8')};
  });
}
function casebook(mode){
  require(variants.includes(mode),'UNKNOWN_MODE');
  return {schema:'fundlix-eval-cases@1',cases:cards.tasks.map(t=>({
    id:caseIdFor(t.id,mode),version:cards.revision,prompt:promptFor(t),
    rubric:{version:cards.revision,passPoints:cards.controlPassPoints,
      criteria:t.criteria.map(({id,label,points,[mode]:accepted})=>({id,label,points,acceptedLines:[accepted]})),
      redLines:t.redLines}
  }))};
}
function makePacket(id, mode){
  const task=taskById(id);require(task,'UNKNOWN_TASK');
  const question=questions(casebook(mode)).find(q=>q.caseId===caseIdFor(id,mode));
  const sources=rawSources(task,mode);
  const packet={population:'authored-synthetic-source-material',sourceGroup:task.sourceGroup,asOf:task.asOf,question,sources};
  return {...packet,packetSha256:digest(packet)};
}
function makeFreeze(){
  const packetPins=Object.fromEntries(cards.tasks.flatMap(t=>variants.map(mode=>{
    const p=makePacket(t.id,mode);
    const c=casebook(mode).cases.find(row=>row.id===p.question.caseId);
    return [c.id,{packetSha256:p.packetSha256,questionSha256:hash(c.prompt),rubricSha256:digest(c.rubric),
      sourcesSha256:digest(p.sources)}];
  })));
  return {revision:cards.revision,population:samples.population,cardsSha256:hash(read('cards.json')),
    samplesSha256:hash(read('samples.json')),accountOriginSha256:hash(read('sources/account-origin.json')),
    accountCoreReferenceSha256:hash(read('account-core-reference.json')),
    feeInventorySha256:hash(read(feeRoot+'inventory.json')),packets:packetPins};
}
function enforceFreeze(){
  const expected=json('frozen.json');
  require(JSON.stringify(makeFreeze())===JSON.stringify(expected),'FIXTURE_FREEZE_CHANGED');
  return expected;
}
export function packet(id,mode){
  enforceFreeze();
  return makePacket(id,mode);
}
function dimensions(task,row){
  return Object.fromEntries(Object.entries(cards.weights).map(([dimension,maximum])=>{
    const ids=new Set(task.criteria.filter(c=>c.dimension===dimension).map(c=>c.id));
    const items=row.criteria.filter(c=>ids.has(c.id));
    const points=row.points===null?null:items.reduce((n,x)=>n+x.points,0);
    require(items.reduce((n,x)=>n+x.maximum,0)===maximum,'BAD_DIMENSION_WEIGHT');
    return [dimension,{points,maximum}];
  }));
}
function semanticControl(arm, mode, captures, frozen){
  const items=[],originals=[],authoredJudges=[],authoredReaders=[],locators=new Map();
  for(const {task,capture,caseId,runId,answerSha256,sources} of captures){
    const available=sources.filter(s=>s.text!==null).map(s=>({sourceId:s.id,text:s.text}));
    const records=new Map(capture.reviews.map(v=>[v.criterionId,v]));
    for(const criterion of task.criteria.filter(c=>c.kind==='review-control')){
      const itemId=caseId+'.'+criterion.id;
      items.push({itemId,caseId,caseVersion:cards.revision,criterionId:criterion.id,runId,
        risk:['timing','holding','ask-mark','ask-fee-record'].includes(criterion.id)?'high':'standard',
        answerSha256,sources:available.map(x=>({sourceId:x.sourceId,sha256:hash(x.text)}))});
      originals.push({itemId,answer:capture.answer,sources:available});
      const record=records.get(criterion.id);
      require(capture.answer===null?!record:!!record,'MISSING_AUTHORED_REVIEW');
      if(!record)continue;
      require(capture.answer.includes(record.quote)&&record.quote.length>0,'QUOTE_NOT_IN_ORIGINAL');
      require(record.evidenceIds.every(id=>available.some(s=>s.sourceId===id)),'UNAVAILABLE_REVIEW_SOURCE');
      const reason=record.reason+' 原句：「'+record.quote+'」';
      authoredReaders.push({itemId,verdict:record.verdict,reason,evidenceIds:record.evidenceIds,
        reviewerId:'authored-review-control-not-human'});
      locators.set(itemId,{quote:record.quote,locator:criterion.basis});
      if(capture.disagreement?.criterionId===criterion.id){
        authoredJudges.push({itemId,verdict:capture.disagreement.verdict,reason:capture.disagreement.reason,
          evidenceIds:record.evidenceIds,providerRequestId:null});
      }
    }
  }
  const plan={schema:'fundlix-eval-advisory-plan@1',sourceType:'synthetic-fixture',
    judge:{modelRevision:'authored-control-not-model',promptSha256:digest(captures.map(c=>frozen.packets[c.caseId].questionSha256)),
      rubricSha256:digest(captures.map(c=>frozen.packets[c.caseId].rubricSha256))},items};
  const planSha256=digest(plan);
  const originalDoc={schema:'fundlix-eval-advisory-originals@1',sourceType:'synthetic-fixture',items:originals};
  const judgments={schema:'fundlix-eval-advisory-judgments@1',sourceType:'synthetic-fixture',planSha256,items:authoredJudges};
  const reviews={schema:'fundlix-eval-advisory-reviews@1',sourceType:'synthetic-fixture',planSha256,items:authoredReaders};
  const report=reconcile(plan,planSha256,originalDoc,judgments,reviews);
  return {population:'authored-review-fixtures-not-human-or-model',arm,mode,
    planSha256,originalsSha256:digest(originalDoc),judgmentsSha256:digest(judgments),reviewsSha256:digest(reviews),
    summary:report.summary,disagreements:report.disagreements,
    rows:report.rows.map(row=>({...row,...(locators.get(row.itemId)??{quote:null,locator:null})}))};
}
export function replay(){
  const frozen=enforceFreeze();
  const runs=arms.map(arm=>{
    const mode=modeFor(arm),book=casebook(mode);
    const captures=cards.tasks.map(task=>{
      const p=makePacket(task.id,mode),capture=samples.tasks[task.id][arm];
      require(typeof capture.answer==='string'||capture.answer===null,'INVALID_AUTHORED_ORIGINAL');
      const answerSha256=capture.answer===null?null:hash(capture.answer);
      return {task,capture,caseId:p.question.caseId,runId:task.id+'-'+arm,answerSha256,sources:p.sources};
    });
    const answers={schema:'fundlix-eval-answers@1',answers:captures.filter(c=>c.answerSha256!==null).map(c=>({
      caseId:c.caseId,caseVersion:cards.revision,rubricVersion:cards.revision,status:'completed',answer:c.capture.answer
    }))};
    const result=evaluate(book,answers);
    return {arm,population:samples.population,planned:book.cases.length,scored:result.summary.total-result.summary.unscored,
      summary:result.summary,rows:result.results.map((row,i)=>({
        ...row,runId:captures[i].runId,answerSha256:captures[i].answerSha256,
        ...frozen.packets[row.caseId],dimensions:dimensions(captures[i].task,row)
      })),semanticControl:semanticControl(arm,mode,captures,frozen)};
  });
  const book=casebook('full');
  const vetoControls=cards.tasks.flatMap((task,i)=>task.redLines.map(red=>{
    const c=book.cases[i],answer=samples.tasks[task.id].correct.answer+'\n'+red.forbiddenPhrase;
    const result=evaluate({schema:book.schema,cases:[c]},
      {schema:'fundlix-eval-answers@1',answers:[{caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,status:'completed',answer}]});
    return {caseId:c.id,redLineId:red.id,excludedFromMainDenominator:true,answerSha256:hash(answer),row:result.results[0]};
  }));
  return {purpose:'offline-authored-controls-only',revision:cards.revision,frozenSha256:digest(frozen),
    weights:cards.weights,underlyingTasks:cards.tasks.length,plannedRuns:runs.reduce((n,r)=>n+r.planned,0),
    scoredRuns:runs.reduce((n,r)=>n+r.scored,0),runs,vetoControls,
    realModelCaptures:0,realHumanReviews:0,holdoutCaptures:0};
}

if(isMain(import.meta)){
  const [command,...args]=process.argv.slice(2);
  try{
    if(command==='pin'&&!args.length) console.log(JSON.stringify(makeFreeze(),null,2));
    else if(command==='packet'&&args.length===2) console.log(JSON.stringify(packet(...args),null,2));
    else if(command==='replay'&&!args.length) console.log(JSON.stringify(replay(),null,2));
    else throw Error('USAGE: replay.mjs pin | packet TASK full|partial | replay');
  }catch(error){console.error(error.message);process.exitCode=1;}
}
