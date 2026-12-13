import assert from "node:assert/strict";
import { base, fixtureContext, json, launchFixtures } from "./browser-fixtures.mjs";

const {browser} = await launchFixtures("ride-auto-estimate");
const geography = [
  { id:"pickup", place_name:"Fixture pickup, Umkomaas", center:[30.8,-30.2] },
  { id:"beach", place_name:"Fixture beach, Umkomaas", center:[30.84,-30.22] },
  { id:"station", place_name:"Fixture station, Umkomaas", center:[30.87,-30.25] },
];
try {
  for (const [path, signedIn, scheme] of [["/ride",true,"light"],["/ride",true,"dark"],["/ride",false,"light"],["/delivery",true,"dark"]]) {
    const {context,page,errors}=await fixtureContext(browser,390,scheme,signedIn?"USER":"");
    const quotes=[], writes=[];
    try {
      await page.clock.install();
      let releaseFirst;
      const held = new Promise(resolve => { releaseFirst=resolve; });
      await page.route("https://api.mapbox.com/**", route=>{
        const url=new URL(route.request().url());
        if (!url.pathname.includes("/geocoding/")) return route.abort();
        const term=decodeURIComponent(url.pathname.split("/").at(-1)).toLowerCase();
        return route.fulfill({headers:{"access-control-allow-origin":"*"},json:{features:geography.filter(x=>term.includes(x.id))}});
      });
      await page.route("**/api/transport/quote",async route=>{
        const body=route.request().postDataJSON();
        quotes.push(body);
        if(quotes.length===1&&signedIn&&path==="/ride")await held;
        const distance = body.dropoff.address.includes("station")?12:8;
        try {
          await json(route,{token:"synthetic-only",quote:{service:body.service,productId:body.productId,route:{distanceKm:distance,durationMin:14,geometry:{type:"LineString",coordinates:[geography[0].center,geography[2].center]}},totalCents:1200+distance*955,testMode:true,availableDrivers:1},options:[{productId:"go",totalCents:1200+distance*955},{productId:"comfort",totalCents:1800+distance*1555}]});
        } catch {
          // The browser is expected to abort the first response when the route changes.
          if(quotes.length<2)throw Error("Fixture quote response failed");
        }
      });
      for(const endpoint of ["**/api/transport/confirm","**/api/checkout"])await page.route(endpoint,route=>{
        if(route.request().method()!=="GET")writes.push(route.request().url());
        return json(route,{error:"Fixture: no booking or payment"},503);
      });
      await page.goto(new URL(path,base).href,{timeout:95000});
      if(path==="/ride"){
        const tiers=page.getByRole("group",{name:"Ride options"}).getByRole("button");
        assert.equal(await tiers.count(),3);
        for(const [i, name] of ["Go","Comfort","XL"].entries()) assert.match(await tiers.nth(i).innerText(),new RegExp("nowww "+name));
        const geometry = await page.evaluate(() => {
          const content = document.querySelector(".app-shell-dock-content");
          const dock = document.querySelector(".dock-float");
          return content && dock && {
            scrollBottom: content.getBoundingClientRect().bottom,
            dockTop: dock.getBoundingClientRect().top,
            contentScrolls: content.scrollHeight > content.clientHeight,
          };
        });
        assert.ok(geometry?.contentScrolls && geometry.scrollBottom <= geometry.dockTop, "the dock must not cover the ride scroll area");
        const quoteAction = page.locator(".journey-quote-action");
        await quoteAction.scrollIntoViewIfNeeded();
        assert.equal(await quoteAction.evaluate(button => {
          const rect = button.getBoundingClientRect();
          return button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
        }), true, "the dock must not intercept the fare action");
      } else assert.equal(await page.getByRole("group",{name:"Ride options"}).count(),0);
      const from=page.getByRole("combobox",{name:"Pickup"}), to=page.getByRole("combobox",{name:"Destination"});
      async function find(input,term){
        await input.fill(term);
        await page.clock.runFor(500);
        return page.getByRole("option").filter({hasText:"Fixture "+term.toLowerCase()});
      }
      await (await find(from,"pickup")).click();
      const first=await find(to,"beach");
      await first.waitFor();
      await page.clock.runFor(550);
      assert.equal(quotes.length,0,"unselected typed address must not quote");
      await first.click();
      await page.clock.runFor(500);
      if(signedIn&&path==="/ride"){
        await page.getByText("Calculating road distance and fare.",{exact:true}).waitFor({timeout:3500});
        assert.equal(quotes.length,1);
        await (await find(to,"station")).click();
        await page.clock.runFor(520);
        await page.getByText(/^12\.0 km · Road travel estimate/).waitFor();
        releaseFirst();
        await page.clock.runFor(500);
        assert.equal(await page.getByText(/^8\.0 km · Road travel estimate/).count(),0);
        assert.equal(await page.getByRole("button",{name:"Confirm & continue to payment"}).isDisabled(),true);
        await page.getByRole("button",{name:/nowww Comfort/}).click();
        await page.clock.runFor(600);
        assert.equal(quotes.length,2,"switching tiers must not bill another automatic route");
        assert.equal(await page.getByRole("button",{name:"Confirm & continue to payment"}).count(),0);
      } else assert.equal(quotes.length,0,"signed-out or parcel screens must not quote automatically");
      assert.deepEqual(writes,[]);
      assert.deepEqual(errors,[]);
      console.log("PASS",path,scheme,signedIn?"signed in":"signed out","quotes:",quotes.length,"writes:",writes.length);
    } finally {await context.close();}
  }
} finally {await browser.close();}
