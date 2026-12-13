import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {build} from "esbuild";
const root=process.cwd();
const {chromium}=createRequire(resolve(root,"mobile/package.json"))("playwright-core");
const source = await build({
  absWorkingDir:root, bundle:true, write:false, jsx:"automatic",
  stdin:{resolveDir:root,loader:"tsx",contents:`
   import {createRoot} from "react-dom/client";
   import {LiveMap} from "./components/map/live-map";
   const root=createRoot(document.getElementById("app"));
   window.renderFixture=(measured)=>root.render(<LiveMap height={200} pickup={{address:"Fixture pickup",lat:-30,lng:31}}
     dropoff={measured?{address:"Fixture destination",lat:-30.02,lng:31.04}:undefined}
     routeCoords={measured?[[31,-30],[31.01,-30.015],[31.04,-30.02]]:undefined} />);
   window.renderFixture(false);
  `},
  plugins:[{name:"no-provider-network",setup(b){
    b.onResolve({filter:/^(mapbox-gl.*|@\/lib\/mapbox|@\/lib\/store|@\/components\/theme\/theme-provider)$/},args=>({path:args.path,namespace:"stub"}));
    b.onLoad({filter:/.*/,namespace:"stub"},({path})=>{
      if(path.endsWith(".css"))return {contents:""};
      if(path.endsWith("/mapbox"))return {contents:'export const getMapboxToken=()=>window.fixtureToken===false?undefined:"pk.synthetic";'};
      if(path.endsWith("/store"))return {contents:'export const apiFetch=()=>{throw Error("unexpected network request")};'};
      if(path.endsWith("theme-provider"))return {contents:'export const useTheme=()=>({resolved:"light"});'};
      return {contents:`
        const events={};
        window.mapFixture={emit:name=>events[name]?.(),resizes:0,mounted:false};
        class Map {constructor(){window.mapFixture.mounted=true} on(k,fn){events[k]=fn}
          addControl(){} remove(){} resize(){window.mapFixture.resizes++}
          setStyle(){} getSource(){} addSource(){} addLayer(){} getZoom(){return 4} easeTo(){} fitBounds(){}}
        class Marker {setLngLat(){return this} setPopup(){return this} addTo(){return this} remove(){}}
        class Popup {setText(){return this}}
        export default {Map,Marker,Popup,LngLatBounds:class{extend(){}},NavigationControl:class{},supported:()=>window.fixtureWebgl!==false};
      `};
    });
  }}],
});
const b=await chromium.launch({executablePath:process.env.SMOKE_CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
try {
  for(const [width,colorScheme] of [[320,"dark"],[390,"light"],[430,"dark"]]){
    const p=await b.newPage({viewport:{width,height:760},colorScheme});
    const failures=[];
    try {
      await p.route("**/*",route=>{failures.push(route.request().url());return route.abort();});
      await p.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div>');
      const errors=[];
      p.on("pageerror",e=>errors.push(e.message));
      if(width===430)await p.evaluate(()=>{window.fixtureToken=false;});
      if(width===320)await p.evaluate(()=>{window.fixtureWebgl=false;});
      await p.addScriptTag({content:source.outputFiles[0].text});
      if(width===390){
        await p.waitForFunction(()=>window.mapFixture?.mounted);
        await p.evaluate(()=>window.mapFixture.emit("error"));
      }
      const map=p.locator('[aria-label="Route and last reported location map"]');
      const fallback=p.getByText("Interactive map unavailable",{exact:true});
      await fallback.waitFor();
      await p.getByText("Fixture pickup",{exact:true}).waitFor();
      assert.equal(await p.getByText("Road-route diagram. Not for navigation.").count(),0,"invented a route before a real line existed");
      await p.evaluate(()=>window.renderFixture(true));
      await p.getByText("Road-route diagram. Not for navigation.").waitFor();
      await p.getByText("Fixture destination",{exact:true}).waitFor();
      assert.equal(await p.locator("figure polyline").count(),2);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(width===390){
        assert.equal(await map.evaluate(el=>el.offsetHeight),0);
        await p.evaluate(()=>window.mapFixture.emit("load"));
        await fallback.waitFor({state:"hidden",timeout:3500});
        await p.waitForFunction(()=>window.mapFixture.resizes===1);
        assert.equal(await map.evaluate(el=>el.offsetHeight),200);
        await p.evaluate(()=>window.mapFixture.emit("error"));
        await p.getByText(/Route preview. An Admiral has not been assigned/).waitFor();
        assert.equal(await fallback.count(),0,"a late tile failure hid the recovered map");
      }
      assert.deepEqual(errors,[]);
      assert.deepEqual(failures,[]);
      console.log("PASS",width,colorScheme,"address fallback, measured-only diagram, zero network",width===390?"and runtime map recovery":"");
    } finally {await p.close();}
  }
} finally {await b.close();}
