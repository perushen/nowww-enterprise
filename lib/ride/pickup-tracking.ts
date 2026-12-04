export type TrackingData = {
  booking?: { id?: string; status?: string };
  drivers?: { id?: string; currentLat?: number; currentLng?: number }[];
  simulated?: boolean;
  freshness?: string;
  ageSeconds?: number | null;
  etaMin?: number | null;
  etaFresh?: boolean | null;
  etaAgeSeconds?: number | null;
};
export type TrackingSnapshot =
  | { kind: "data"; data: TrackingData }
  | { kind: "offline" | "unavailable" };
export type PickupState = "paused" | "unavailable" | "vehicle_unverified" | "location_unverified" | "on_the_way" | "near_pickup";

const recent=(value:unknown,max:number)=>typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=max;
export function pickupFixIsCurrent(snapshot:TrackingSnapshot|null,driverId:string|undefined){
  if(snapshot?.kind!=="data" || !driverId || snapshot.data.freshness!=="fresh" || !recent(snapshot.data.ageSeconds,90))return false;
  return snapshot.data.drivers?.some(driver=>driver.id===driverId &&
    typeof driver.currentLat==="number" && Number.isFinite(driver.currentLat) && Math.abs(driver.currentLat)<=90 &&
    typeof driver.currentLng==="number" && Number.isFinite(driver.currentLng) && Math.abs(driver.currentLng)<=180)===true;
}

export function pickupHeadline(input: {
  snapshot: TrackingSnapshot | null;
  state?: PickupState;
  offline: boolean;
  hasPlate: boolean;
  driverId?:string;
}) {
  const { snapshot,state,offline,hasPlate,driverId }=input;
  if (state==="paused") return { title:"Pickup paused", detail:"Do not board. Contact NOWWW support.", tone:"warning" } as const;
  if (!hasPlate || state==="vehicle_unverified") return { title:"Check vehicle details", detail:"The registration isn’t available. Do not board until you can match the car.", tone:"warning" } as const;
  if (offline || snapshot?.kind==="offline") return { title:"Can’t refresh ETA", detail:"Check your connection. A previous estimate isn’t live.", tone:"neutral" } as const;
  if (!snapshot) return { title:"Checking pickup ETA", detail:"Wait at your confirmed pickup point.", tone:"neutral" } as const;
  if (snapshot.kind!=="data") return { title:"ETA unavailable", detail:"Stay at your pickup point. Message your General if you need to coordinate.", tone:"neutral" } as const;
  const { data }=snapshot;
  const usable=pickupFixIsCurrent(snapshot,driverId);
  if(!usable || state==="location_unverified")
    return { title:"Location delayed", detail:"Waiting for a new location from your General.", tone:"neutral" } as const;
  if (state==="near_pickup") return { title:"General nearby", detail:"Check the car before showing your PIN.", tone:"ready" } as const;
  const minutes=data.etaMin;
  if (recent(data.etaAgeSeconds,60) && data.etaFresh===true && typeof minutes==="number" && Number.isSafeInteger(minutes) && minutes>0 && minutes<=120)
    return { title:`About ${minutes} min`, detail:data.simulated===true?"Simulated pickup estimate":"Estimated time to pickup", tone:"ready" } as const;
  return { title:"ETA updating", detail:"We’ll show a fresh estimate when the route is available.", tone:"neutral" } as const;
}
