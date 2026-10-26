"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { x402LoginRedirectForOrder } from "@/lib/x402-login-return";
import { apiFetch, useSession } from "@/lib/store";
import { appKitEnabled, useNowwwWallet, type NowwwWalletProvider } from "@/components/wallet/reown-appkit";
const NETWORK = "eip155:8453", ASSET = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
type Attempt = {
 id:string; status:string; amountCents:number; amountAtomic:string; nonce:string;
 receiver:string; network:string; asset:string; expiresAt:string; transaction:string|null;
 requirements: {scheme:string;network:string;amount:string;asset:string;payTo:string;maxTimeoutSeconds:number;extra:{name:string;version:string;assetTransferMethod:string;paymentFlow:string}};
 required: {x402Version:number;resource:{url:string;description:string;mimeType:string};accepts:unknown[]};
};
type Snapshot = {bookingId:string;bookingStatus:string;available:boolean;attempt:Attempt|null;provider:string|null};
type Wallet = {request(args:{method:string;params?:unknown[]}):Promise<unknown>};
const ADDRESS=/^0x[0-9a-fA-F]{40}$/, NONCE=/^0x[0-9a-fA-F]{64}$/;
const price=(n:number)=>(n/100).toLocaleString("en-ZA",{style:"currency",currency:"ZAR"});
function assertSnapshot(x:unknown,bookingId:string): Snapshot {
 if(!x||typeof x!=="object"||Array.isArray(x))throw Error("Saved checkout response is invalid.");
 const s=x as Snapshot;
 if(s.bookingId!==bookingId||typeof s.available!=="boolean"||!(!s.attempt||typeof s.attempt==="object"))throw Error("Order payment identity changed.");
 const a=s.attempt;
 if(a) {
  if(!NONCE.test(a.nonce)||!ADDRESS.test(a.receiver)||/^0x0{40}$/i.test(a.receiver)||a.network!==NETWORK||
   a.asset!==ASSET||!Number.isSafeInteger(a.amountCents)||a.amountCents<100||
   !/^[1-9][0-9]{0,77}$/.test(a.amountAtomic)||!Number.isFinite(Date.parse(a.expiresAt))||
   !a.requirements||a.requirements.network!==NETWORK||a.requirements.asset!==ASSET||
   a.requirements.amount!==a.amountAtomic||a.requirements.payTo.toLowerCase()!==a.receiver.toLowerCase()||
   a.requirements.extra?.name!=="USD Coin"||a.requirements.extra?.version!=="2"||
   a.requirements.extra?.assetTransferMethod!=="eip3009"||
   a.requirements.scheme!=="exact"||a.required?.x402Version!==2)
   throw Error("Unverified mainnet amount or recipient. Do not sign.");
  const url = new URL(a.required.resource.url);
  if(url.origin!==window.location.origin||url.pathname!=="/api/checkout/x402/mainnet"||
     url.searchParams.get("bookingId")!==bookingId||url.searchParams.size!==1)
   throw Error("Payment resource is not the original NOWWW checkout.");
 }
 return s;
}
const usd=(atomic:string)=>{
 const n=atomic.padStart(7,"0");
 return n.slice(0,-6)+"."+n.slice(-6);
};
type WalletConnection = { walletProvider?: NowwwWalletProvider; connectedAddress?: string; openConnect?: () => void | Promise<unknown> };
export default function MainnetCheckout() {
  return appKitEnabled ? <AppKitMainnetCheckout /> : <MainnetCheckoutCore />;
}
function AppKitMainnetCheckout() {
  const { walletProvider, connectedAddress, openConnect } = useNowwwWallet();
  return <MainnetCheckoutCore walletProvider={walletProvider} connectedAddress={connectedAddress} openConnect={openConnect} />;
}
function MainnetCheckoutCore({ walletProvider, connectedAddress, openConnect }: WalletConnection) {
 const params=useSearchParams(), bookingId=params.get("bookingId")||"";
 const userId=useSession(s=>s.userId);
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [working,setWorking]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [uncertain,setUncertain]=useState(false);
 const once=useRef(false), identity=useRef<string|null>(null);
 const stamp=userId+":"+bookingId;
 // Never display an earlier account's order after the authenticated identity
 // or booking changes while a network request or wallet interaction is pending.
 const activeStamp=useRef(stamp);
 activeStamp.current=stamp;
 const scopeStillCurrent=useCallback(()=>activeStamp.current===stamp,[stamp]);
 const endpoint="/api/checkout/x402/mainnet?bookingId="+encodeURIComponent(bookingId);
 const refresh=useCallback(async()=>{
  if(!scopeStillCurrent()||!userId||!bookingId||once.current)return;
  once.current=true;setWorking(true);setError("");
  try{
   const res=await apiFetch(endpoint,{cache:"no-store",signal:AbortSignal.timeout(15000)});
   const body:unknown=await res.json();
   if(!res.ok)throw Error("Original payment status unavailable. Do not retry the transfer.");
   if(!scopeStillCurrent())return;
   const parsed=assertSnapshot(body,bookingId);
   if(identity.current && identity.current!==JSON.stringify(parsed.attempt&&[parsed.attempt.id,parsed.attempt.receiver,parsed.attempt.amountAtomic,parsed.attempt.nonce]))
     throw Error("Saved payment terms changed. Contact support before approving another payment.");
   identity.current=JSON.stringify(parsed.attempt&&[parsed.attempt.id,parsed.attempt.receiver,parsed.attempt.amountAtomic,parsed.attempt.nonce]);
   setSnapshot(parsed);
   if(parsed.attempt?.status==="PAID"||parsed.attempt?.status==="REJECTED")setUncertain(false);
   else if(parsed.attempt&&parsed.attempt.status!=="PREPARED")setUncertain(true);
  }catch(e){if(scopeStillCurrent()){setUncertain(true);setError(e instanceof Error?e.message:"Cannot verify payment. Do not retry.");}}
  finally{if(scopeStillCurrent()){once.current=false;setWorking(false);}}
 },[endpoint,bookingId,userId,stamp,scopeStillCurrent]);
 useEffect(()=>{
   // Clear prior order state before launching the replacement scope's read.
   once.current=false;identity.current=null;setSnapshot(null);
   setUncertain(false);setError("");setNotice("");setWorking(false);
 },[stamp]);
 useEffect(()=>{void refresh();},[refresh]);
 async function prepare(){
  if(!scopeStillCurrent()||working||!bookingId||!snapshot?.available||snapshot.attempt||uncertain)return;
  once.current=true;setWorking(true);setError("");setNotice("");
  try{
   const res=await apiFetch("/api/checkout/x402/mainnet",{method:"POST",body:JSON.stringify({bookingId}),signal:AbortSignal.timeout(20000)});
   const raw:unknown=await res.json();
   if(!scopeStillCurrent())return;
   if(res.status!==402&&!res.ok)throw Error("Mainnet checkout is unavailable. Check saved order.");
   const parsed=assertSnapshot(raw,bookingId);
   setSnapshot(parsed);identity.current=JSON.stringify(parsed.attempt&&[parsed.attempt.id,parsed.attempt.receiver,parsed.attempt.amountAtomic,parsed.attempt.nonce]);
   setNotice("Review the exact recipient, USDC amount, and network before signing.");
  }catch(e){if(scopeStillCurrent()){setUncertain(true);setError(e instanceof Error?e.message:"Payment review unavailable.");}}
  finally{if(scopeStillCurrent()){once.current=false;setWorking(false);}}
 }
 async function approve(){
  const a=snapshot?.attempt;if(!scopeStillCurrent()||!a||working||uncertain||!snapshot?.available||a.status!=="PREPARED"||
    Date.parse(a.expiresAt)<=Date.now())return;
  const wallet=walletProvider||(window as Window&{ethereum?:Wallet}).ethereum;
  if(!wallet?.request){if(openConnect){void openConnect();return;}setError("Connect a Base-compatible wallet before approving.");return;}
  once.current=true;setWorking(true);setError("");setNotice("Sign the exact USDC authorisation. No automatic wallet network switch will be made.");
  let signed=false;
  try{
   const chain=await wallet.request({method:"eth_chainId"});
   if(!scopeStillCurrent())return;
   if(chain!=="0x2105")throw Error("Wallet must already be on Base Mainnet (8453). No transaction was submitted.");
   const accounts=await wallet.request({method:"eth_requestAccounts"});
   if(!scopeStillCurrent())return;
   if(!Array.isArray(accounts)||typeof accounts[0]!=="string"||!ADDRESS.test(accounts[0]))throw Error("Valid wallet account required.");
   if(Date.parse(a.expiresAt)<=Date.now())throw Error("Quote expired. Do not sign.");
   const from=accounts[0];
   if(connectedAddress&&connectedAddress.toLowerCase()!==from.toLowerCase())
     throw Error("Connected wallet identity changed. No funds were submitted.");
   const authorization={from,to:a.receiver,value:a.amountAtomic,validAfter:"0",
      validBefore:String(Math.floor(Date.parse(a.expiresAt)/1000)),nonce:a.nonce};
   const message={
    types:{
     EIP712Domain:[{name:"name",type:"string"},{name:"version",type:"string"},{name:"chainId",type:"uint256"},{name:"verifyingContract",type:"address"}],
     TransferWithAuthorization:[
      {name:"from",type:"address"},{name:"to",type:"address"},{name:"value",type:"uint256"},
      {name:"validAfter",type:"uint256"},{name:"validBefore",type:"uint256"},{name:"nonce",type:"bytes32"},
     ],
    },primaryType:"TransferWithAuthorization",
    domain:{name:"USD Coin",version:"2",chainId:8453,verifyingContract:ASSET},
    message:authorization,
   };
   const signature=await wallet.request({method:"eth_signTypedData_v4",params:[from,JSON.stringify(message)]});
   // A user can sign out or select a different booking while the external
   // wallet is open. An obsolete signature must never be posted by this UI.
   if(!scopeStillCurrent())return;
   if(typeof signature!=="string"||!/^0x[0-9a-fA-F]{130}$/.test(signature))throw Error("Wallet did not return an EIP-3009 signature.");
   signed=true;setUncertain(true);
   const payload={x402Version:2,resource:a.required.resource,accepted:a.requirements,payload:{signature,authorization}};
   const encoded=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(payload))));
   const res=await apiFetch("/api/checkout/x402/mainnet",{method:"POST",body:JSON.stringify({bookingId}),headers:{"PAYMENT-SIGNATURE":encoded},signal:AbortSignal.timeout(35000)});
   const body:unknown=await res.json();
   if(!scopeStillCurrent())return;
   if(!res.ok)throw Error("Signed transfer outcome uncertain; check the original order. Do not pay twice.");
   setSnapshot(assertSnapshot(body,bookingId));
   setNotice("Settlement status saved. Continue checking the original order.");
  }catch(e){
   if(scopeStillCurrent())setError(signed?"Signed transfer outcome cannot be confirmed. Do not sign or pay again.":e instanceof Error?e.message:"Wallet authorization failed.");
  }finally{if(scopeStillCurrent()){once.current=false;setWorking(false);}}
 }
 const a=snapshot?.attempt;
 return <section className="card-surface mx-auto max-w-2xl space-y-5 p-5 sm:p-8" aria-label="Base mainnet checkout">
   <h1 className="text-2xl font-bold">Pay with USDC on Base</h1>
   <p className="text-sm text-muted">A signed transfer authorises real money. Review the amount and NOWWW recipient carefully. Never approve a second transfer while the original is being checked.</p>
   {!bookingId?<p role="alert">Open a specific NOWWW order to review its payment.</p>:null}
   {bookingId&&!userId?<div className="space-y-3 rounded-xl border p-4">
     <p className="text-sm">Sign in to NOWWW in this browser with the same account used to place the order. Your app sign-in does not automatically transfer to an external wallet browser.</p>
     <Link className="inline-flex rounded-lg border px-4 py-3 font-medium" href={x402LoginRedirectForOrder(bookingId,"mainnet")}>Sign in and return to this order</Link>
   </div>:null}
   {!snapshot?<p role="status">Reading private payment status…</p>:null}
   {snapshot&&!snapshot.available?<p role="status" className="rounded-lg border p-3">Live Base USDC checkout is not yet authorised. No wallet action is available.</p>:null}
   {a?<div className="rounded-lg border p-4 space-y-2 text-sm">
     <div><strong>Order:</strong> {bookingId}</div>
     <div><strong>ZAR amount:</strong> {price(a.amountCents)}</div>
     <div><strong>USDC amount:</strong> {usd(a.amountAtomic)} USDC</div>
     <div><strong>Network:</strong> Base Mainnet (8453)</div>
     <div className="break-all"><strong>NOWWW receiving wallet:</strong> {a.receiver}</div>
     <div><strong>Quote valid until:</strong> {new Date(a.expiresAt).toLocaleString("en-ZA")}</div>
     <div><strong>Status:</strong> {a.status}</div>
     {a.transaction?<div className="break-all"><strong>Transaction:</strong> {a.transaction}</div>:null}
   </div>:null}
   {error?<p role="alert" className="text-sm">{error}</p>:null}
   {notice?<p role="status" className="text-sm">{notice}</p>:null}
   {a&&["UNKNOWN","SETTLING","VERIFYING","SETTLED"].includes(a.status)?<p role="status">The original payment is being reconciled. Do not authorise another payment.</p>:null}
   {a?.status==="PAID"?<p role="status">Original payment and booking ledger confirmed.</p>:null}
   {snapshot?.available&&openConnect?<button type="button" disabled={working} onClick={()=>void openConnect()} className="rounded-lg border px-4 py-3"> {connectedAddress ? "Connected: "+connectedAddress.slice(0,6)+"…"+connectedAddress.slice(-4) : "Connect Uniswap Wallet"} </button>:null}
   {snapshot?.available&&!a?<button type="button" disabled={working||uncertain} onClick={prepare} className="rounded-lg border px-4 py-3 font-medium">Prepare payment review</button>:null}
   {snapshot?.available&&a?.status==="PREPARED"?<button type="button" disabled={working||uncertain||Date.parse(a.expiresAt)<=Date.now()} onClick={approve} className="rounded-lg border px-4 py-3 font-medium">Approve exact USDC transfer</button>:null}
   <div className="flex flex-wrap gap-3"><button type="button" disabled={working} onClick={()=>void refresh()} className="rounded-lg border px-4 py-3">Read original status</button>
   <Link href="/orders" className="rounded-lg border px-4 py-3">View orders</Link></div>
 </section>;
}
