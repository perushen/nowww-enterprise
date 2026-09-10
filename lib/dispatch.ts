import { haversineKm } from "@/lib/ride/geo";
export type DriverPosition = {currentLat:number|null;currentLng:number|null;locationUpdatedAt:Date|null;locationAccuracy:number|null};
export function freshLocation(d:DriverPosition,now=Date.now()) {
 const age=d.locationUpdatedAt?now-d.locationUpdatedAt.getTime():Infinity;
 return typeof d.currentLat==="number"&&Number.isFinite(d.currentLat)&&Math.abs(d.currentLat)<=90&&typeof d.currentLng==="number"&&Number.isFinite(d.currentLng)&&Math.abs(d.currentLng)<=180&&age>=0&&age<90000&&typeof d.locationAccuracy==="number"&&Number.isFinite(d.locationAccuracy)&&d.locationAccuracy>=0&&d.locationAccuracy<=200;
}
export function nearPickup(d:DriverPosition,p:{lat:number;lng:number},radius=15){return freshLocation(d)&&haversineKm(p,{lat:d.currentLat!,lng:d.currentLng!})<=radius;}
