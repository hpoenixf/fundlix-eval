// Mount the existing Fetch operator handler inside a trusted Node HTTP host.
// This bridge does not listen on a port, choose a credential, authenticate a
// user, authorize work or create an execution job.
export function nodeOperator(handler,{origin}){
  const base=new URL(origin);
  if(!['https:','http:'].includes(base.protocol)||base.username||base.password||
    base.pathname!=='/'||base.search||base.hash||
    (base.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(base.hostname)))
    throw Error('INVALID_OPERATOR_ORIGIN');
  if(typeof handler!=='function')throw Error('INVALID_OPERATOR_HANDLER');
  // An optional context is supplied by the existing host middleware, never
  // extracted from a browser header or copied into the Fetch Request.
  return async(req,res,context)=>{
    const fail=(code,status)=>res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}).end(JSON.stringify({error:code}));
    try{
      // Never derive the public URL or the origin check from an incoming Host
      // or X-Forwarded-Host header. The existing, authenticated mount owns it.
      if(typeof req.url!=='string'||!/^\/operator\/[a-z0-9./-]*$/.test(req.url)||
        req.url.includes('//')||req.url.split('/').some(segment=>segment==='.'||segment==='..'))
        return fail('NOT_FOUND',404);
      const url=new URL(req.url,base.origin);
      if(url.origin!==base.origin||!url.pathname.startsWith('/operator/'))return fail('NOT_FOUND',404);
      const headers=new Headers(req.headers);
      headers.set('host',base.host);
      for(const name of ['forwarded','x-forwarded-host','x-forwarded-proto','x-forwarded-for','x-real-ip'])headers.delete(name);
      const method=req.method??'GET',options={method,headers,
        ...(['GET','HEAD'].includes(method)?{}:{body:req,duplex:'half'})};
      const response=await handler(new Request(url,options),context);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    }catch{
      if(!res.headersSent)return fail('OPERATOR_REQUEST_FAILED',500);
      res.destroy();
    }
  };
}
