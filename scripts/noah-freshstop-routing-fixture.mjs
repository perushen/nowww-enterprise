const real=globalThis.fetch;
globalThis.fetch=async (input,init)=>{
 const u=new URL(input instanceof URL?input:typeof input==='string'?input:input.url);
 if(u.origin==='http://127.0.0.1:36843')return real(input,init);
 if(u.origin==='https://api.mapbox.com'&&u.pathname.startsWith('/directions/v5/mapbox/driving/')&&u.searchParams.get('access_token')==='pk.synthetic_no_network'){
   const coordinates=u.pathname.split('/').at(-1).split(';').map(p=>p.split(',').map(Number));
   return Response.json({routes:[{distance:3538,duration:620,geometry:{type:'LineString',coordinates}}]});
 }
 throw Error('External networking blocked by rehearsal fixture');
};
