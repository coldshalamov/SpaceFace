// A request is a single data-only commit on the shared QA branch. It never
// pushes the working branch, stages work or updates the integration queue.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { matrix } from './model.mjs';

export const repo = 'coldshalamov/SpaceFace';
export const branch = 'qa/measurement-board';
const exec=(cmd,args,options={})=>execFileSync(cmd,args,{encoding:'utf8',windowsHide:true,timeout:90000,...options}).trim();
export const gh=(...args)=>exec('gh',[...args,'--repo',repo]);
const git=(...args)=>exec('git',args);
const hostFiles=['model.mjs','run.mjs','measure.yml'];

export function resolvePublic(name) {
  assert(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,110}$/.test(name),'Use GitHub branch names or commit IDs');
  return exec('gh',['api','repos/'+repo+'/commits/'+encodeURIComponent(name),'--jq','.sha']);
}

export function submit(req,{install=false}={}) {
  const rows=matrix(req);
  assert(/^https:\/\/github\.com\/coldshalamov\/SpaceFace(?:\.git)?$/i.test(git('remote','get-url','--push','origin')), 'Wrong repository');
  const ref='refs/heads/'+branch;
  const remote=git('ls-remote','origin',ref).split(/\s/)[0];
  assert(remote || install,'Board is not deployed');
  const parent=remote || resolvePublic('master');
  if(remote) git('fetch','--quiet','--no-tags','--filter=blob:none','origin',ref);
  const dir=mkdtempSync(join(tmpdir(),'spaceface-request-'));
  const temp=(args,input)=>exec('git',args,{input,env:{...process.env,GIT_INDEX_FILE:join(dir,'index')}});
  try {
    temp(['read-tree',parent]);
    function put(path,contents) {
      const blob=temp(['hash-object','-w','--stdin'],contents);
      temp(['update-index','--add','--cacheinfo','100644,'+blob+','+path]);
    }
    for(const file of hostFiles) {
      const path=file==='measure.yml'?'.github/workflows/measurement-board.yml':'scripts/ci/board/'+file;
      const source=readFileSync(new URL(file,import.meta.url),'utf8').replaceAll('\r\n','\n');
      if(install) put(path,source);
      else assert.equal(git('show',parent+':'+path),source.trim(),'Local board differs from deployed version. Refresh the tooling.');
    }
    put('measurement.json',JSON.stringify(req,null,2)+'\n');
    const tree=temp(['write-tree']);
    const paths=git('diff-tree','--no-commit-id','--name-only','-r',parent,tree).split('\n').filter(Boolean);
    const allowed=['measurement.json'];
    if(install) allowed.push('.github/workflows/measurement-board.yml','scripts/ci/board/model.mjs','scripts/ci/board/run.mjs');
    assert(paths.every(p=>allowed.includes(p)), 'Unexpected QA files '+paths);
    const title=[req.mode,rows.length+' cases',req.axis?.name,req.base.slice(0,10),'vs',req.candidates.map(c=>c.slice(0,10)).join(',')].filter(Boolean).join(' ');
    const commit=temp(['commit-tree',tree,'-p',parent,'-m',title]);
    console.log('QA commit',commit,'files',paths.join(', ')||'same request');
    git('push','origin',commit+':'+ref);
    console.log('https://github.com/'+repo+'/commit/'+commit+'/checks');
    return commit;
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
